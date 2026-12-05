import { createActivityGenerator } from "./activity.js";
import { createLoop } from "./animate.js";
import { AUDIO_DEFAULTS, AUDIO_PROFILES, AUDIO_PROFILE_LIST, createAudioEngine } from "./audio.js";
import { applyPlannedMove, diagnoseDefragOutcome, planDefrag } from "./defrag.js";
import {
  DRIVE_SPECS,
  checkInvariants,
  computeStats,
  createDrive,
  describeDrive,
  filenameAt,
  formatBytes,
  formatCount,
} from "./disk.js";
import { drawMap, drawSwatch } from "./render.js";

const shell = document.querySelector("#shell");
const appWindow = document.querySelector("#app-window");
const mapWrap = document.querySelector("#map-wrap");
const mapCanvas = document.querySelector("#map");
const mapSummary = document.querySelector("#map-summary");
const liveStatus = document.querySelector("#live-status");
const driveSelect = document.querySelector("#drive");
const modeSelect = document.querySelector("#mode");
const speedSelect = document.querySelector("#speed");
const statusText = document.querySelector("#status-text");
const progressBar = document.querySelector("#progress-bar");
const progress = document.querySelector("#progress");
const progressLabel = document.querySelector("#progress-label");
const progressReadout = document.querySelector("#progress-readout");
const elapsedInput = document.querySelector("#elapsed");
const currentFile = document.querySelector("#current-file");
const fragLabel = document.querySelector("#frag-label");
const launcher = document.querySelector("#launcher");
const taskWindow = document.querySelector("#task-window");
const taskStart = document.querySelector("#task-start");
const startMenu = document.querySelector("#start-menu");
const taskMute = document.querySelector("#task-mute");
const taskMuteLabel = document.querySelector("#task-mute-label");
const taskClock = document.querySelector("#task-clock");
const maxButton = document.querySelector("#max-button");

const buttons = {
  analyze: document.querySelector("#analyze-button"),
  defrag: document.querySelector("#defrag-button"),
  pause: document.querySelector("#pause-button"),
  resume: document.querySelector("#resume-button"),
  stop: document.querySelector("#stop-button"),
  reset: document.querySelector("#reset-button"),
  details: document.querySelector("#details-button"),
  sound: document.querySelector("#sound-button"),
  about: document.querySelector("#about-button"),
};

const dialogs = {
  about: document.querySelector("#about-dialog"),
  analysis: document.querySelector("#analysis-dialog"),
  done: document.querySelector("#done-dialog"),
  details: document.querySelector("#details-dialog"),
  sound: document.querySelector("#sound-dialog"),
};

const soundControls = {
  enabled: document.querySelector("#sound-enabled"),
  profile: document.querySelector("#sound-profile"),
  profileDesc: document.querySelector("#sound-profile-desc"),
  volume: document.querySelector("#sound-volume"),
  volumeReadout: document.querySelector("#sound-volume-readout"),
  spindle: document.querySelector("#sound-spindle"),
  seek: document.querySelector("#sound-seek"),
  spin: document.querySelector("#sound-spin"),
  preview: document.querySelector("#sound-preview"),
  note: document.querySelector("#sound-note"),
};

const audio = createAudioEngine();
globalThis.__defraggleAudio = {
  getState: () => audio.getState(),
  getMetrics: () => audio.getMetrics(),
};

const stats = {
  fs: document.querySelector("#stat-fs"),
  capacity: document.querySelector("#stat-capacity"),
  cluster: document.querySelector("#stat-cluster"),
  used: document.querySelector("#stat-used"),
  free: document.querySelector("#stat-free"),
  frag: document.querySelector("#stat-frag"),
  files: document.querySelector("#stat-files"),
  passes: document.querySelector("#stat-passes"),
  relocated: document.querySelector("#stat-relocated"),
};

const detailFields = {
  mode: document.querySelector("#detail-mode"),
  elapsed: document.querySelector("#detail-elapsed"),
  passes: document.querySelector("#detail-passes"),
  relocated: document.querySelector("#detail-relocated"),
  frag: document.querySelector("#detail-frag"),
  created: document.querySelector("#detail-created"),
  deleted: document.querySelector("#detail-deleted"),
  modified: document.querySelector("#detail-modified"),
  events: document.querySelector("#detail-events"),
};

const specByLetter = new Map(DRIVE_SPECS.map((spec) => [spec.letter, spec]));
const drives = new Map();
let currentLetter = DRIVE_SPECS[0].letter;
let session = null;
let planning = false;
let planToken = 0;
let shownMs = 0;
let progressRatio = 0;
let filename = "";
let status = "Ready.";
let previouslyFocused = null;
let lastMilestone = 0;

// Bounded aggregate counters for the current or most recent session.
const sessionStats = {
  passes: 0,
  relocated: 0,
  filesCreated: 0,
  filesDeleted: 0,
  filesModified: 0,
  activityEvents: 0,
};

// Cached DOM strings to avoid redundant writes during animation ticks.
const domCache = {
  fs: "",
  capacity: "",
  cluster: "",
  used: "",
  free: "",
  fragLabel: "",
  frag: "",
  files: "",
  passes: "",
  relocated: "",
  aspect: "",
  elapsed: "00:00:00",
  filename: "",
  progressLabel: "",
  progressReadout: "",
  percent: -1,
  status: "Ready.",
  summary: "",
};

function setTextCached(node, key, value) {
  if (domCache[key] === value) return;
  domCache[key] = value;
  node.textContent = value;
}

function setValueCached(node, key, value) {
  if (domCache[key] === value) return;
  domCache[key] = value;
  node.value = value;
}

function freshSeed() {
  if (globalThis.crypto && crypto.getRandomValues) {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0];
  }
  return (Math.random() * 4294967296) >>> 0;
}

function currentDrive() {
  return drives.get(currentLetter);
}

function currentMode() {
  return modeSelect.value === "classic" ? "classic" : "endless";
}

function resetSessionStats() {
  sessionStats.passes = 0;
  sessionStats.relocated = 0;
  sessionStats.filesCreated = 0;
  sessionStats.filesDeleted = 0;
  sessionStats.filesModified = 0;
  sessionStats.activityEvents = 0;
}

function formatElapsed(ms, { subsecond = false } = {}) {
  if (subsecond && ms > 0 && ms < 10000) {
    const totalCs = Math.max(1, Math.round(ms / 10));
    const hours = Math.floor(totalCs / 360000);
    const minutes = Math.floor((totalCs % 360000) / 6000);
    const seconds = Math.floor((totalCs % 6000) / 100);
    const cs = totalCs % 100;
    const pad = (value) => String(value).padStart(2, "0");
    return pad(hours) + ":" + pad(minutes) + ":" + pad(seconds) + "." + pad(cs);
  }
  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (value) => String(value).padStart(2, "0");
  return pad(hours) + ":" + pad(minutes) + ":" + pad(seconds);
}

function announce(text) {
  if (!text) return;
  if (liveStatus.textContent === text) {
    liveStatus.textContent = "";
    void liveStatus.offsetWidth;
  }
  liveStatus.textContent = text;
}

function setStatus(text) {
  status = text;
  setTextCached(statusText, "status", text);
}

function setProgress(ratio, readoutOverride = null) {
  progressRatio = Math.max(0, Math.min(1, ratio));
  const percent = Math.round(progressRatio * 100);
  if (domCache.percent !== percent) {
    domCache.percent = percent;
    progressBar.style.width = percent + "%";
    progress.setAttribute("aria-valuenow", String(percent));
  }
  let label;
  if (session && session.continuous) {
    label = "Current pass (continuous)";
  } else if (currentMode() === "endless") {
    label = "Current pass (continuous)";
  } else {
    label = "Progress";
  }
  setTextCached(progressLabel, "progressLabel", label);

  let readout;
  if (readoutOverride !== null) {
    readout = readoutOverride;
  } else if (session && session.continuous) {
    readout = "Pass #" + session.passNumber + " · " + percent + "%";
  } else {
    readout = percent + "%";
  }
  setTextCached(progressReadout, "progressReadout", readout);
}

function busy() {
  return planning || Boolean(session);
}

function isFocusableVisible(el) {
  if (!el || typeof el.focus !== "function" || el === document.body) return false;
  if (el.disabled) return false;
  if (el.closest("[hidden], [inert]")) return false;
  return el.getClientRects().length > 0;
}

function fallbackFocusTarget() {
  if (!appWindow.hidden) {
    const candidates = [
      buttons.defrag,
      buttons.analyze,
      buttons.pause,
      buttons.resume,
      buttons.reset,
      driveSelect,
    ];
    for (const candidate of candidates) {
      if (isFocusableVisible(candidate)) return candidate;
    }
  }
  if (isFocusableVisible(launcher)) return launcher;
  return taskWindow;
}

function syncControls() {
  const active = Boolean(session);
  const paused = Boolean(session && session.paused);
  const running = active && !paused;
  const isBusy = busy();
  const activeBefore = document.activeElement;

  buttons.analyze.disabled = isBusy;
  buttons.defrag.disabled = isBusy;
  buttons.pause.disabled = !running;
  buttons.resume.disabled = !paused;
  buttons.stop.disabled = !active;
  driveSelect.disabled = isBusy;
  modeSelect.disabled = isBusy;
  appWindow.setAttribute("aria-busy", running ? "true" : "false");

  // Keep keyboard users from losing focus when the button they activated disables itself.
  if (activeBefore && activeBefore.disabled && appWindow.contains(activeBefore)) {
    let target = null;
    if (activeBefore === buttons.pause && !buttons.resume.disabled) target = buttons.resume;
    else if (activeBefore === buttons.resume && !buttons.pause.disabled) target = buttons.pause;
    else if ((activeBefore === buttons.analyze || activeBefore === buttons.defrag) && !buttons.pause.disabled) {
      target = buttons.pause;
    } else {
      target = fallbackFocusTarget();
    }
    if (isFocusableVisible(target)) target.focus();
  }
}

function phaseText(phase, driveLetter) {
  if (phase === "analyze") return "Analyzing drive " + driveLetter + ":...";
  if (phase === "relocate") return "Moving fragmented files...";
  if (phase === "compact") return "Consolidating free space...";
  if (phase === "activity") return "Simulating background disk activity...";
  if (phase === "pass-pause") return "Optimization pass complete.";
  if (phase === "idle") return "Waiting for disk activity...";
  return "Working...";
}

function redraw(showMarks = true) {
  const drive = currentDrive();
  if (!drive || appWindow.hidden) return;
  drawMap(mapCanvas, drive, showMarks && session ? session.marks : null);
}

function updateSummary(drive, driveStats, extra) {
  const text = describeDrive(drive, driveStats, extra);
  setTextCached(mapSummary, "summary", text);
}

function renderDriveStats(drive, driveStats, scanning) {
  setTextCached(stats.fs, "fs", drive.filesystem + " · " + drive.volume + " · " + drive.serial);
  setTextCached(stats.capacity, "capacity", drive.capacityLabel + " (" + formatCount(drive.totalClusters) + " clusters)");
  setTextCached(stats.cluster, "cluster", formatBytes(drive.clusterBytes) + " (simulation)");
  setTextCached(stats.used, "used", formatCount(driveStats.used) + " clusters (" + formatBytes(driveStats.used * drive.clusterBytes) + ")");
  setTextCached(stats.free, "free", formatCount(driveStats.free) + " clusters (" + formatBytes(driveStats.free * drive.clusterBytes) + ")");
  setTextCached(fragLabel, "fragLabel", scanning ? "Fragmentation (scanned)" : "Fragmentation");
  const fragValue = scanning ? driveStats.scannedFragmentation : driveStats.fragmentation;
  setTextCached(stats.frag, "frag", fragValue.toFixed(1) + "%");
  setTextCached(stats.files, "files", formatCount(driveStats.fileCount) + " files, " + formatCount(driveStats.fragmentedFiles) + " fragmented");
  setTextCached(stats.passes, "passes", formatCount(sessionStats.passes));
  setTextCached(stats.relocated, "relocated", formatCount(sessionStats.relocated));
  const aspect = drive.cols + " / " + drive.rows;
  if (domCache.aspect !== aspect) {
    domCache.aspect = aspect;
    mapWrap.style.setProperty("--map-aspect", aspect);
  }
}

function updateDetailsDialog() {
  if (dialogs.details.hidden) return;
  const drive = currentDrive();
  const driveStats = computeStats(drive);
  const activeMs = session ? loop.getElapsed() : shownMs;
  detailFields.mode.textContent = currentMode() === "endless" ? "Endless (continuous)" : "Classic (single pass)";
  detailFields.elapsed.textContent = formatElapsed(activeMs, { subsecond: !session && activeMs > 0 && activeMs < 10000 });
  detailFields.passes.textContent = formatCount(sessionStats.passes);
  detailFields.relocated.textContent = formatCount(sessionStats.relocated);
  detailFields.frag.textContent = driveStats.fragmentation.toFixed(1) + "%";
  detailFields.created.textContent = formatCount(sessionStats.filesCreated);
  detailFields.deleted.textContent = formatCount(sessionStats.filesDeleted);
  detailFields.modified.textContent = formatCount(sessionStats.filesModified);
  detailFields.events.textContent = formatCount(sessionStats.activityEvents);
}

function maybeAnnounceMilestone(percent, type) {
  if (session && session.continuous) return;
  const milestones = [25, 50, 75];
  for (const mark of milestones) {
    if (percent >= mark && lastMilestone < mark) {
      lastMilestone = mark;
      const label = type === "analyze" ? "Analysis" : "Defragmentation";
      announce(label + " " + mark + "% complete.");
    }
  }
}

function updateView(result) {
  const drive = currentDrive();
  if (result && typeof result.elapsed === "number") {
    shownMs = result.elapsed;
    setValueCached(elapsedInput, "elapsed", formatElapsed(shownMs));
  }

  // When a frame processed 0 units (e.g. Slow speed between moves), only clock ticks.
  if (result && result.processed === 0 && !result.done && !result.forcePaint) {
    updateDetailsDialog();
    return;
  }

  const scanning = Boolean(result && result.phase === "analyze" && !result.done);
  const driveStats = computeStats(drive, scanning ? result.scanLimit : drive.totalClusters);
  renderDriveStats(drive, driveStats, scanning);

  if (result && typeof result.filename === "string") {
    filename = result.filename;
  }
  setValueCached(currentFile, "filename", filename);

  if (result && typeof result.progress === "number") {
    setProgress(result.progress, result.readoutOverride ?? null);
  }

  if (session && session.paused) {
    setStatus("Paused.");
  } else if (result && result.statusOverride) {
    setStatus(result.statusOverride);
  } else if (result && result.phase && !result.done) {
    const percent = Math.round((result.progress || 0) * 100);
    setStatus(phaseText(result.phase, drive.letter) + " " + percent + "%");
    if (session) maybeAnnounceMilestone(percent, session.type);
  }

  redraw(!(result && result.reduced));
  updateSummary(drive, driveStats, status);
  updateDetailsDialog();
}

function finish(result) {
  if (!session) return;
  const activeSession = session;
  const type = activeSession.type;
  const letter = activeSession.letter;
  session = null;
  loop.stop();
  audio.onSessionComplete({ keepSpinningBrief: !(result && result.error) && type === "analyze" });
  syncControls();

  const drive = drives.get(letter);
  const driveStats = computeStats(drive);

  if (result && typeof result.elapsed === "number") {
    shownMs = result.elapsed;
  }
  setValueCached(elapsedInput, "elapsed", formatElapsed(shownMs, { subsecond: true }));
  filename = "";
  setValueCached(currentFile, "filename", "");

  if (result && result.error) {
    setProgress(typeof result.progress === "number" ? result.progress : progressRatio);
    renderDriveStats(drive, driveStats, false);
    redraw(false);
    let errorMsg;
    if (result.invariantErrors && result.invariantErrors.length) {
      errorMsg = "Stopped. A virtual filesystem invariant check failed.";
    } else if (result.appliedInSession === 0) {
      errorMsg = "Stopped. A safety check failed before any clusters moved.";
    } else {
      errorMsg = "Stopped after a safety check failed. Earlier cluster moves remain in a valid disk state.";
    }
    setStatus(errorMsg);
    updateSummary(drive, driveStats, status);
    updateDetailsDialog();
    announce(errorMsg);
    return;
  }

  if (type === "defrag") {
    sessionStats.passes += 1;
  }

  setProgress(1);
  renderDriveStats(drive, driveStats, false);
  redraw(false);
  updateDetailsDialog();

  if (type === "analyze") {
    setStatus("Analysis complete.");
    updateSummary(drive, driveStats, status);
    announce("Analysis complete. Drive " + drive.letter + ": is " + driveStats.fragmentation.toFixed(1) + "% fragmented.");
    openAnalysis(drive, driveStats);
  } else {
    const outcome = diagnoseDefragOutcome(drive);
    setStatus(outcome.status === "complete" ? "Defragmentation complete." : "Defragmentation finished with remaining fragmentation.");
    updateSummary(drive, driveStats, status);
    if (outcome.status === "complete") {
      announce("Defragmentation complete. Drive " + drive.letter + ": is fully defragmented.");
    } else {
      announce("Defragmentation finished. " + driveStats.fragmentedFiles + " files remain fragmented.");
    }
    openDone(drive, driveStats, outcome);
  }
}

function stepEndless(activeSession, drive, budget) {
  if (budget <= 0) {
    return {
      done: false,
      phase: activeSession.stage === "defrag" ? activeSession.lastPhase : activeSession.stage,
      progress: progressRatio,
      scanLimit: activeSession.stage === "analyze" ? activeSession.index : drive.totalClusters,
    };
  }

  activeSession.marks.fill(0);

  if (activeSession.stage === "analyze") {
    const start = activeSession.index;
    const end = Math.min(drive.totalClusters, start + budget);
    let crossedBoundary = false;
    let prevId = start > 0 ? drive.map[start - 1] : 0;
    for (let i = start; i < end; i += 1) {
      activeSession.marks[i] = 1;
      const curId = drive.map[i];
      if (curId !== prevId) {
        crossedBoundary = true;
        prevId = curId;
      }
    }
    activeSession.index = end;
    if (end > start) {
      audio.onActivity({
        kind: "analyze",
        count: end - start,
        speed: speedSelect.value,
        headPos: end - 1,
        totalClusters: drive.totalClusters,
        crossedBoundary,
      });
    }
    const ratio = activeSession.index / drive.totalClusters;
    const scannedName = end > start ? filenameAt(drive, end - 1) : "";

    if (activeSession.index >= drive.totalClusters) {
      let moves;
      try {
        moves = planDefrag(drive);
      } catch (error) {
        console.error(error);
        const invariantErrors = checkInvariants(drive);
        return {
          done: true,
          error: true,
          errorDetail: error.message,
          invariantErrors,
          phase: "analyze",
          progress: 0,
          appliedInSession: activeSession.appliedMoves,
        };
      }
      if (moves.length > 0) {
        activeSession.stage = "defrag";
        activeSession.moves = moves;
        activeSession.index = 0;
        activeSession.lastPhase = moves[0].phase;
        loop.setMode("defrag");
        return {
          done: false,
          forcePaint: true,
          phase: activeSession.lastPhase,
          filename: "",
          progress: 0,
          statusOverride: phaseText(activeSession.lastPhase, drive.letter) + " 0%",
          scanLimit: drive.totalClusters,
        };
      }
      // Already optimal or layout-constrained: pause briefly then simulate activity.
      activeSession.moves = [];
      activeSession.stage = "idle";
      activeSession.index = 0;
      loop.setMode("idle");
      audio.onActivity({ kind: "idle" });
      return {
        done: false,
        forcePaint: true,
        phase: "idle",
        filename: "",
        progress: 0,
        readoutOverride: "Waiting for activity",
        statusOverride: "Waiting for disk activity...",
        scanLimit: drive.totalClusters,
      };
    }

    return {
      done: false,
      phase: "analyze",
      filename: scannedName,
      progress: ratio,
      scanLimit: activeSession.index,
    };
  }

  if (activeSession.stage === "defrag") {
    const end = Math.min(activeSession.moves.length, activeSession.index + budget);
    let movedName = "";
    let phase = activeSession.moves.length
      ? activeSession.moves[Math.min(activeSession.index, activeSession.moves.length - 1)].phase
      : "relocate";
    let frameMoves = 0;
    let maxDist = 0;
    let totalDist = 0;
    let groupChanged = false;
    let lastHead = activeSession.lastHeadPos || 0;
    try {
      for (let i = activeSession.index; i < end; i += 1) {
        const move = activeSession.moves[i];
        applyPlannedMove(drive, move);
        activeSession.index = i + 1;
        activeSession.appliedMoves += 1;
        sessionStats.relocated += 1;
        activeSession.marks[move.from] = 2;
        activeSession.marks[move.to] = 2;
        movedName = drive.files[move.fileId - 1].name;
        phase = move.phase;
        frameMoves += 1;
        const dist = Math.abs(move.to - move.from);
        totalDist += dist;
        if (dist > maxDist) maxDist = dist;
        if (move.groupId !== activeSession.lastGroupId) {
          groupChanged = true;
          activeSession.lastGroupId = move.groupId;
        }
        lastHead = move.to;
      }
    } catch (error) {
      console.error(error);
      const invariantErrors = checkInvariants(drive);
      if (invariantErrors.length) console.error("Invariant errors:", invariantErrors);
      return {
        done: true,
        error: true,
        errorDetail: error.message,
        invariantErrors,
        phase,
        progress: activeSession.moves.length ? activeSession.index / activeSession.moves.length : 0,
        appliedInSession: activeSession.appliedMoves,
      };
    }

    activeSession.lastHeadPos = lastHead;
    if (frameMoves > 0) {
      audio.onActivity({
        kind: phase,
        count: frameMoves,
        speed: speedSelect.value,
        maxDistance: maxDist / drive.totalClusters,
        avgDistance: (totalDist / frameMoves) / drive.totalClusters,
        groupChanged,
        headPos: lastHead,
        totalClusters: drive.totalClusters,
      });
    }

    activeSession.lastPhase = phase;
    if (activeSession.index >= activeSession.moves.length) {
      // Release completed move plan immediately for garbage collection.
      activeSession.moves = [];
      sessionStats.passes += 1;
      activeSession.stage = "pass-pause";
      activeSession.index = 0;
      loop.setMode("idle");
      audio.onActivity({ kind: "pass-pause" });
      announce("Optimization pass " + sessionStats.passes + " complete.");
      return {
        done: false,
        forcePaint: true,
        phase: "pass-pause",
        filename: "",
        progress: 1,
        readoutOverride: "Pass #" + activeSession.passNumber + " complete",
        statusOverride: "Optimization pass complete.",
        scanLimit: drive.totalClusters,
      };
    }

    const ratio = activeSession.index / activeSession.moves.length;
    return {
      done: false,
      phase,
      filename: movedName,
      progress: ratio,
      scanLimit: drive.totalClusters,
    };
  }

  if (activeSession.stage === "pass-pause" || activeSession.stage === "idle") {
    activeSession.index += budget;
    if (activeSession.index >= 1) {
      activeSession.stage = "activity";
      activeSession.activityBatch = activeSession.activityGen.planBatch(drive);
      activeSession.index = 0;
      loop.setMode("activity");
      return {
        done: false,
        forcePaint: true,
        phase: "activity",
        filename: "",
        progress: 0,
        readoutOverride: "Background activity",
        statusOverride: "Simulating background disk activity...",
        scanLimit: drive.totalClusters,
      };
    }
    return {
      done: false,
      phase: activeSession.stage,
      progress: progressRatio,
      readoutOverride: activeSession.stage === "pass-pause" ? "Pass #" + activeSession.passNumber + " complete" : "Waiting for activity",
      statusOverride: phaseText(activeSession.stage, drive.letter),
      scanLimit: drive.totalClusters,
    };
  }

  if (activeSession.stage === "activity") {
    let lastLabel = "Simulating background disk activity...";
    let lastName = "";
    let created = 0;
    let deleted = 0;
    let modified = 0;
    let lastCluster = activeSession.lastHeadPos || 0;
    const stepsToRun = Math.min(budget, activeSession.activityBatch.length - activeSession.index);
    for (let k = 0; k < stepsToRun; k += 1) {
      const intent = activeSession.activityBatch[activeSession.index];
      activeSession.index += 1;
      const act = activeSession.activityGen.applyStep(drive, intent);
      if (act.ok) {
        sessionStats.activityEvents += 1;
        if (act.kind === "create") {
          sessionStats.filesCreated += 1;
          created += 1;
        } else if (act.kind === "delete") {
          sessionStats.filesDeleted += 1;
          deleted += 1;
        } else if (act.kind === "modify") {
          sessionStats.filesModified += 1;
          modified += 1;
        }
        const markVal = act.kind === "delete" ? 1 : 2;
        for (const idx of act.clusters) {
          activeSession.marks[idx] = markVal;
          lastCluster = idx;
        }
      }
      lastLabel = act.statusText || lastLabel;
      lastName = act.filename || lastName;
    }

    activeSession.lastHeadPos = lastCluster;
    if (created + deleted + modified > 0) {
      audio.onActivity({
        kind: "fs-activity",
        created,
        deleted,
        modified,
        speed: speedSelect.value,
        headPos: lastCluster,
        totalClusters: drive.totalClusters,
      });
    }

    if (activeSession.index >= activeSession.activityBatch.length) {
      activeSession.activityBatch = [];
      activeSession.passNumber += 1;
      activeSession.stage = "analyze";
      activeSession.index = 0;
      loop.setMode("analyze");
      return {
        done: false,
        forcePaint: true,
        phase: "analyze",
        filename: "",
        progress: 0,
        statusOverride: "Preparing next optimization pass...",
        scanLimit: 0,
      };
    }

    const ratio = activeSession.activityBatch.length ? activeSession.index / activeSession.activityBatch.length : 0;
    return {
      done: false,
      forcePaint: true,
      phase: "activity",
      filename: lastName,
      progress: ratio,
      readoutOverride: "Background activity",
      statusOverride: lastLabel,
      scanLimit: drive.totalClusters,
    };
  }

  return { done: false, phase: "idle", progress: 0, scanLimit: drive.totalClusters };
}

function step(budget) {
  const activeSession = session;
  if (!activeSession) return { done: true, cancelled: true };
  const drive = drives.get(activeSession.letter);

  if (activeSession.continuous) {
    return stepEndless(activeSession, drive, budget);
  }

  if (budget <= 0) {
    return {
      done: false,
      phase: activeSession.type === "analyze" ? "analyze" : activeSession.lastPhase,
      progress: progressRatio,
      scanLimit: activeSession.type === "analyze" ? activeSession.index : drive.totalClusters,
    };
  }

  activeSession.marks.fill(0);

  if (activeSession.type === "analyze") {
    const start = activeSession.index;
    const end = Math.min(drive.totalClusters, start + budget);
    let crossedBoundary = false;
    let prevId = start > 0 ? drive.map[start - 1] : 0;
    for (let i = start; i < end; i += 1) {
      activeSession.marks[i] = 1;
      const curId = drive.map[i];
      if (curId !== prevId) {
        crossedBoundary = true;
        prevId = curId;
      }
    }
    activeSession.index = end;
    if (end > start) {
      audio.onActivity({
        kind: "analyze",
        count: end - start,
        speed: speedSelect.value,
        headPos: end - 1,
        totalClusters: drive.totalClusters,
        crossedBoundary,
      });
    }
    const done = activeSession.index >= drive.totalClusters;
    return {
      done,
      phase: "analyze",
      filename: end > start ? filenameAt(drive, end - 1) : "",
      progress: activeSession.index / drive.totalClusters,
      scanLimit: activeSession.index,
    };
  }

  const end = Math.min(activeSession.moves.length, activeSession.index + budget);
  let movedName = "";
  let phase = activeSession.moves.length
    ? activeSession.moves[Math.min(activeSession.index, activeSession.moves.length - 1)].phase
    : "relocate";
  let frameMoves = 0;
  let maxDist = 0;
  let totalDist = 0;
  let groupChanged = false;
  let lastHead = activeSession.lastHeadPos || 0;
  try {
    for (let i = activeSession.index; i < end; i += 1) {
      const move = activeSession.moves[i];
      applyPlannedMove(drive, move);
      activeSession.index = i + 1;
      activeSession.appliedMoves += 1;
      sessionStats.relocated += 1;
      activeSession.marks[move.from] = 2;
      activeSession.marks[move.to] = 2;
      movedName = drive.files[move.fileId - 1].name;
      phase = move.phase;
      frameMoves += 1;
      const dist = Math.abs(move.to - move.from);
      totalDist += dist;
      if (dist > maxDist) maxDist = dist;
      if (move.groupId !== activeSession.lastGroupId) {
        groupChanged = true;
        activeSession.lastGroupId = move.groupId;
      }
      lastHead = move.to;
    }
  } catch (error) {
    console.error(error);
    const invariantErrors = checkInvariants(drive);
    if (invariantErrors.length) console.error("Invariant errors:", invariantErrors);
    return {
      done: true,
      error: true,
      errorDetail: error.message,
      invariantErrors,
      phase,
      progress: activeSession.moves.length ? activeSession.index / activeSession.moves.length : 0,
      appliedInSession: activeSession.appliedMoves,
    };
  }

  activeSession.lastHeadPos = lastHead;
  if (frameMoves > 0) {
    audio.onActivity({
      kind: phase,
      count: frameMoves,
      speed: speedSelect.value,
      maxDistance: maxDist / drive.totalClusters,
      avgDistance: (totalDist / frameMoves) / drive.totalClusters,
      groupChanged,
      headPos: lastHead,
      totalClusters: drive.totalClusters,
    });
  }

  activeSession.lastPhase = phase;
  const done = activeSession.index >= activeSession.moves.length;
  const ratio = activeSession.moves.length === 0 ? 1 : activeSession.index / activeSession.moves.length;
  return { done, phase, filename: movedName, progress: ratio, scanLimit: drive.totalClusters };
}

const loop = createLoop({ step, paint: onPaint });

function onPaint(result) {
  if (!session || result.cancelled) return;
  if (result.done) {
    finish(result);
    return;
  }
  updateView(result);
}

function begin(next) {
  const drive = drives.get(next.letter);
  const continuous = Boolean(next.continuous);
  resetSessionStats();
  session = {
    type: next.type,
    continuous,
    stage: continuous ? "analyze" : next.type,
    passNumber: 1,
    letter: next.letter,
    index: next.index || 0,
    moves: next.moves || [],
    activityBatch: [],
    activityGen: continuous ? createActivityGenerator(specByLetter.get(next.letter), freshSeed()) : null,
    marks: new Uint8Array(drive.totalClusters),
    paused: false,
    appliedMoves: 0,
    lastPhase: next.type === "analyze" || continuous ? "analyze" : "relocate",
    lastGroupId: -1,
    lastHeadPos: 0,
  };
  shownMs = 0;
  lastMilestone = 0;
  filename = "";
  setValueCached(currentFile, "filename", "");
  setValueCached(elapsedInput, "elapsed", "00:00:00");
  setProgress(0);
  const startMsg = continuous
    ? "Analyzing drive " + drive.letter + ":... 0%"
    : next.type === "analyze"
      ? "Analyzing drive " + drive.letter + ":... 0%"
      : "Moving fragmented files... 0%";
  setStatus(startMsg);
  syncControls();
  if (continuous) {
    announce("Continuous defragmentation started on drive " + drive.letter + ":.");
  } else {
    announce(next.type === "analyze" ? "Analysis started for drive " + drive.letter + ":." : "Defragmentation started for drive " + drive.letter + ":.");
  }
  loop.setSpeed(speedSelect.value);
  audio.onSessionStart(continuous ? "analyze" : next.type);
  loop.start(continuous ? "analyze" : next.type);
}

function startAnalyze() {
  if (busy()) return;
  closeDialogs({ restoreFocus: false });
  if (audio.getState().enabled) audio.initFromUserGesture();
  begin({ type: "analyze", letter: currentLetter, continuous: false });
}

function startDefrag() {
  if (busy()) return;
  closeDialogs({ restoreFocus: false });
  if (audio.getState().enabled) audio.initFromUserGesture();
  if (currentMode() === "endless") {
    begin({ type: "defrag", letter: currentLetter, continuous: true });
    return;
  }
  planning = true;
  setStatus("Planning defragmentation...");
  syncControls();
  const letter = currentLetter;
  const token = ++planToken;
  window.setTimeout(() => {
    if (token !== planToken) return;
    planning = false;
    if (currentLetter !== letter || session) {
      syncControls();
      return;
    }
    let moves;
    try {
      moves = planDefrag(drives.get(letter));
    } catch (error) {
      console.error(error);
      setStatus("Could not plan a safe defragmentation. The disk was not changed.");
      announce("Could not plan a safe defragmentation.");
      syncControls();
      return;
    }
    begin({ type: "defrag", letter, moves, continuous: false });
    if (!moves.length) {
      onPaint({ done: true, phase: "relocate", progress: 1, filename: "", elapsed: 0 });
    }
  }, 30);
}

function cancelPlanning() {
  if (!planning) return;
  planToken += 1;
  planning = false;
}

function stopSession({ silent = false } = {}) {
  const wasPlanning = planning;
  cancelPlanning();
  if (!session) {
    audio.onStop();
    if (wasPlanning) {
      setStatus("Stopped. The disk was not changed.");
      syncControls();
      if (!silent) announce(status);
    }
    return;
  }

  const activeSession = session;
  const drive = drives.get(activeSession.letter);
  const wasContinuous = activeSession.continuous;
  const wasAnalyze = !wasContinuous && activeSession.type === "analyze";
  let finalProgress = progressRatio;
  if (wasAnalyze) {
    finalProgress = activeSession.index / drive.totalClusters;
  } else if (!wasContinuous) {
    finalProgress = activeSession.moves.length ? activeSession.index / activeSession.moves.length : 0;
  }
  const elapsed = loop.getElapsed();

  // Clear retained move/activity arrays before dropping session.
  activeSession.moves = [];
  activeSession.activityBatch = [];
  session = null;
  loop.stop();
  audio.onStop();
  shownMs = elapsed;
  setValueCached(elapsedInput, "elapsed", formatElapsed(shownMs, { subsecond: shownMs > 0 && shownMs < 10000 }));
  setProgress(finalProgress);
  filename = "";
  setValueCached(currentFile, "filename", "");

  const percent = Math.round(finalProgress * 100);
  let msg;
  if (wasContinuous) {
    msg =
      "Continuous defragmentation stopped. " +
      formatCount(sessionStats.passes) +
      (sessionStats.passes === 1 ? " pass, " : " passes, ") +
      formatCount(sessionStats.relocated) +
      " clusters relocated.";
  } else if (wasAnalyze) {
    msg = "Stopped. Analysis cancelled at " + percent + "%.";
  } else {
    msg = "Stopped at " + percent + "%. The disk was left in a valid state.";
  }
  setStatus(msg);
  syncControls();
  updateView(null);
  if (!silent) announce(wasContinuous ? "Continuous defragmentation stopped." : msg);
}

function resetDrive() {
  cancelPlanning();
  closeDialogs({ restoreFocus: false });
  closeStartMenu(false);
  loop.stop();
  audio.onReset();
  if (session) {
    session.moves = [];
    session.activityBatch = [];
  }
  session = null;
  planning = false;
  resetSessionStats();
  drives.set(currentLetter, createDrive(specByLetter.get(currentLetter), freshSeed()));
  shownMs = 0;
  lastMilestone = 0;
  progressRatio = 0;
  filename = "";
  setValueCached(currentFile, "filename", "");
  setValueCached(elapsedInput, "elapsed", "00:00:00");
  setProgress(0);
  setStatus("Drive reset with a new layout.");
  syncControls();
  updateView(null);
  announce("Drive " + currentLetter + ": reset with a new layout.");
}

function anyModalOpen() {
  return Object.values(dialogs).some((dialog) => !dialog.hidden);
}

function modalFocusableItems(modal) {
  return [...modal.querySelectorAll("button, a[href], select, input")].filter((el) => !el.disabled);
}

function focusModalDefault(modal) {
  const focusTarget = modal.querySelector(".default") || modalFocusableItems(modal)[0];
  if (focusTarget) focusTarget.focus();
}

function openModal(modal, returnFocusTo = document.activeElement) {
  previouslyFocused = returnFocusTo;
  modal.hidden = false;
  shell.inert = true;
  focusModalDefault(modal);
}

function closeModal(modal, { restoreFocus = true } = {}) {
  if (modal.hidden) return;
  modal.hidden = true;
  if (modal === dialogs.sound) {
    audio.cancelPreview();
  }
  if (!anyModalOpen()) {
    shell.inert = false;
  }
  if (restoreFocus && !anyModalOpen()) {
    const target = isFocusableVisible(previouslyFocused) ? previouslyFocused : fallbackFocusTarget();
    previouslyFocused = null;
    if (target) target.focus();
  }
}

function closeDialogs(options) {
  closeModal(dialogs.about, options);
  closeModal(dialogs.analysis, options);
  closeModal(dialogs.done, options);
  closeModal(dialogs.details, options);
  closeModal(dialogs.sound, options);
}

function openStartMenu() {
  startMenu.hidden = false;
  taskStart.setAttribute("aria-expanded", "true");
  const firstItem = startMenu.querySelector("button, a[href]");
  if (firstItem) firstItem.focus();
}

function closeStartMenu(restoreFocus = false) {
  if (startMenu.hidden) return;
  startMenu.hidden = true;
  taskStart.setAttribute("aria-expanded", "false");
  if (restoreFocus && isFocusableVisible(taskStart)) taskStart.focus();
}

function openAbout(event) {
  const opener = !startMenu.hidden ? taskStart : (event && event.currentTarget) || document.activeElement;
  closeStartMenu(false);
  openModal(dialogs.about, opener);
}

function openDetails(event) {
  const opener = (event && event.currentTarget) || document.activeElement;
  closeStartMenu(false);
  dialogs.details.hidden = false;
  updateDetailsDialog();
  openModal(dialogs.details, opener);
}

function syncSoundUI() {
  const st = audio.getState();
  soundControls.enabled.checked = st.enabled;
  soundControls.profile.value = st.profile;
  const profileObj = AUDIO_PROFILES[st.profile];
  soundControls.profileDesc.textContent = profileObj ? profileObj.description : "";
  const volPct = Math.round(st.volume * 100);
  soundControls.volume.value = String(volPct);
  soundControls.volumeReadout.textContent = volPct + "%";
  soundControls.spindle.checked = st.spindleEnabled;
  soundControls.seek.checked = st.seekEnabled;
  soundControls.spin.checked = st.spinTransitionsEnabled;

  taskMute.setAttribute("aria-pressed", st.muted ? "true" : "false");
  const muteAction = st.muted ? "Unmute hard drive sounds" : "Mute hard drive sounds";
  taskMute.setAttribute("aria-label", muteAction);
  taskMute.title = muteAction;
  taskMuteLabel.textContent = st.muted ? "Muted" : "Mute";

  if (!st.available) {
    soundControls.note.hidden = false;
    soundControls.note.textContent = "Web Audio is unavailable in this browser. Simulation continues silently.";
  } else if (st.muted) {
    soundControls.note.hidden = false;
    soundControls.note.textContent = "Audio is currently muted from the taskbar.";
  } else if (volPct === 0) {
    soundControls.note.hidden = false;
    soundControls.note.textContent = "Master volume is set to 0%.";
  } else {
    soundControls.note.hidden = true;
    soundControls.note.textContent = "";
  }
}

function openSoundDialog(event) {
  const opener = !startMenu.hidden ? taskStart : (event && event.currentTarget) || document.activeElement;
  closeStartMenu(false);
  syncSoundUI();
  openModal(dialogs.sound, opener);
}

function openAnalysis(drive, driveStats) {
  document.querySelector("#analysis-body").textContent =
    "Drive " + drive.letter + ": is " + driveStats.fragmentation.toFixed(1) + "% fragmented.\n" +
    driveStats.fragmentedFiles + " of " + driveStats.fileCount + " files are stored in more than one piece.\n" +
    formatCount(driveStats.used) + " clusters are in use and " + formatCount(driveStats.free) + " are free.";
  openModal(dialogs.analysis, buttons.defrag);
}

function openDone(drive, driveStats, outcome) {
  const body = document.querySelector("#done-body");
  if (outcome.status === "complete") {
    body.textContent =
      "Drive " + drive.letter + ": is fully defragmented.\n" +
      "Free space was gathered where the reserved clusters allowed it.";
  } else if (outcome.status === "layout-constrained") {
    body.textContent =
      "Drive " + drive.letter + ": is " + driveStats.fragmentation.toFixed(1) + "% fragmented.\n" +
      driveStats.fragmentedFiles + " files could not be made contiguous because reserved clusters or limited free space prevent a large enough contiguous region.";
  } else {
    body.textContent =
      "Drive " + drive.letter + ": is " + driveStats.fragmentation.toFixed(1) + "% fragmented.\n" +
      driveStats.fragmentedFiles + " files remain in more than one piece because the simplified planner could not consolidate a large enough contiguous free run.";
  }
  openModal(dialogs.done, buttons.analyze);
}

function setWindowVisible(visible, { focusTarget = null } = {}) {
  appWindow.hidden = !visible;
  launcher.hidden = visible;
  taskWindow.setAttribute("aria-pressed", visible ? "true" : "false");
  if (visible) {
    requestAnimationFrame(() => redraw());
    if (focusTarget && isFocusableVisible(focusTarget)) {
      focusTarget.focus();
    } else if (!appWindow.contains(document.activeElement)) {
      const target = fallbackFocusTarget();
      if (target) target.focus();
    }
  } else if (focusTarget && isFocusableVisible(focusTarget)) {
    focusTarget.focus();
  }
}

function minimizeWindow() {
  closeStartMenu(false);
  setWindowVisible(false, { focusTarget: taskWindow });
}

function closeWindow() {
  closeStartMenu(false);
  closeDialogs({ restoreFocus: false });
  if (busy()) stopSession();
  audio.onClose();
  setWindowVisible(false, { focusTarget: launcher });
}

function toggleMaximize() {
  const maximized = appWindow.classList.toggle("is-maximized");
  maxButton.setAttribute("aria-label", maximized ? "Restore" : "Maximize");
  requestAnimationFrame(() => redraw());
}

function trapTab(event) {
  if (event.key !== "Tab") return;
  const modal = event.currentTarget;
  const items = modalFocusableItems(modal);
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (!modal.contains(document.activeElement)) {
    event.preventDefault();
    first.focus();
    return;
  }
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function tickClock() {
  taskClock.textContent = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

for (const spec of DRIVE_SPECS) {
  const option = document.createElement("option");
  option.value = spec.letter;
  option.textContent = spec.letter + ":  " + spec.capacityLabel;
  driveSelect.append(option);
  drives.set(spec.letter, createDrive(spec, freshSeed()));
}

for (const profile of AUDIO_PROFILE_LIST) {
  const option = document.createElement("option");
  option.value = profile.id;
  option.textContent = profile.label;
  if (profile.id === AUDIO_DEFAULTS.profile) option.selected = true;
  soundControls.profile.append(option);
}

for (const swatch of document.querySelectorAll(".legend canvas")) {
  drawSwatch(swatch, swatch.dataset.kind);
}

const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
loop.setReduced(motion.matches);
motion.addEventListener("change", () => loop.setReduced(motion.matches));

document.addEventListener("visibilitychange", () => {
  loop.setHidden(document.hidden);
  audio.setHidden(document.hidden);
});

window.addEventListener("pagehide", () => audio.dispose());
window.addEventListener("beforeunload", () => audio.dispose());

driveSelect.addEventListener("change", () => {
  if (busy()) {
    driveSelect.value = currentLetter;
    return;
  }
  currentLetter = driveSelect.value;
  resetSessionStats();
  shownMs = 0;
  lastMilestone = 0;
  filename = "";
  setValueCached(currentFile, "filename", "");
  setValueCached(elapsedInput, "elapsed", "00:00:00");
  setProgress(0);
  setStatus("Ready.");
  updateView(null);
});

modeSelect.addEventListener("change", () => {
  if (busy()) return;
  setProgress(progressRatio);
  updateDetailsDialog();
});

speedSelect.addEventListener("change", () => loop.setSpeed(speedSelect.value));
buttons.analyze.addEventListener("click", startAnalyze);
buttons.defrag.addEventListener("click", startDefrag);
buttons.pause.addEventListener("click", () => {
  if (!session || session.paused) return;
  session.paused = true;
  loop.pause();
  audio.onPause();
  shownMs = loop.getElapsed();
  setValueCached(elapsedInput, "elapsed", formatElapsed(shownMs));
  setStatus("Paused.");
  syncControls();
  updateSummary(currentDrive(), computeStats(currentDrive()), status);
  updateDetailsDialog();
  announce("Paused.");
});
buttons.resume.addEventListener("click", () => {
  if (!session || !session.paused) return;
  session.paused = false;
  loop.resume();
  audio.onResume();
  const drive = currentDrive();
  const phase = session.continuous
    ? session.stage === "defrag"
      ? session.lastPhase
      : session.stage
    : session.type === "analyze"
      ? "analyze"
      : session.lastPhase;
  setStatus(phaseText(phase, drive.letter));
  syncControls();
  announce("Resumed.");
});
buttons.stop.addEventListener("click", () => stopSession());
buttons.reset.addEventListener("click", resetDrive);
buttons.details.addEventListener("click", openDetails);
buttons.sound.addEventListener("click", openSoundDialog);
buttons.about.addEventListener("click", openAbout);
document.querySelector("#start-about").addEventListener("click", openAbout);
document.querySelector("#start-sound").addEventListener("click", openSoundDialog);
document.querySelector("#about-ok").addEventListener("click", () => closeModal(dialogs.about));
document.querySelector("#details-ok").addEventListener("click", () => closeModal(dialogs.details));
document.querySelector("#sound-ok").addEventListener("click", () => closeModal(dialogs.sound));

soundControls.enabled.addEventListener("change", () => {
  audio.setEnabled(soundControls.enabled.checked);
  syncSoundUI();
});
soundControls.profile.addEventListener("change", () => {
  audio.setProfile(soundControls.profile.value);
  syncSoundUI();
});
soundControls.volume.addEventListener("input", () => {
  audio.setVolume(Number(soundControls.volume.value) / 100);
  syncSoundUI();
});
soundControls.spindle.addEventListener("change", () => {
  audio.setSpindleEnabled(soundControls.spindle.checked);
  syncSoundUI();
});
soundControls.seek.addEventListener("change", () => {
  audio.setSeekEnabled(soundControls.seek.checked);
  syncSoundUI();
});
soundControls.spin.addEventListener("change", () => {
  audio.setSpinTransitionsEnabled(soundControls.spin.checked);
  syncSoundUI();
});
soundControls.preview.addEventListener("click", () => {
  audio.previewSound();
  syncSoundUI();
});
taskMute.addEventListener("click", () => {
  audio.setMuted(!audio.getState().muted);
  syncSoundUI();
});
document.querySelector("#analysis-close").addEventListener("click", () => closeModal(dialogs.analysis));
document.querySelector("#analysis-defrag").addEventListener("click", () => {
  closeModal(dialogs.analysis, { restoreFocus: false });
  startDefrag();
});
document.querySelector("#done-ok").addEventListener("click", () => closeModal(dialogs.done));

document.querySelector("#min-button").addEventListener("click", minimizeWindow);
document.querySelector("#close-button").addEventListener("click", closeWindow);
maxButton.addEventListener("click", toggleMaximize);
launcher.addEventListener("click", () => setWindowVisible(true));
taskWindow.addEventListener("click", () => {
  if (appWindow.hidden) setWindowVisible(true);
  else minimizeWindow();
});

taskStart.addEventListener("click", (event) => {
  event.stopPropagation();
  if (startMenu.hidden) openStartMenu();
  else closeStartMenu(false);
});
startMenu.addEventListener("click", (event) => event.stopPropagation());
document.addEventListener("click", () => {
  closeStartMenu(false);
});
document.addEventListener("focusin", (event) => {
  if (!startMenu.hidden && !startMenu.contains(event.target) && event.target !== taskStart) {
    closeStartMenu(false);
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (!dialogs.sound.hidden) closeModal(dialogs.sound);
  else if (!dialogs.about.hidden) closeModal(dialogs.about);
  else if (!dialogs.details.hidden) closeModal(dialogs.details);
  else if (!dialogs.analysis.hidden) closeModal(dialogs.analysis);
  else if (!dialogs.done.hidden) closeModal(dialogs.done);
  else if (!startMenu.hidden) closeStartMenu(true);
});

for (const modal of Object.values(dialogs)) {
  modal.addEventListener("keydown", trapTab);
  modal.addEventListener("mousedown", (event) => {
    if (event.target === modal) {
      event.preventDefault();
      focusModalDefault(modal);
    }
  });
}

new ResizeObserver(() => redraw()).observe(mapWrap);
tickClock();
window.setInterval(tickClock, 15000);
syncControls();
syncSoundUI();
setProgress(0);
updateView(null);
