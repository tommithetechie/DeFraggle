import { createLoop } from "./animate.js";
import { applyPlannedMove, planDefrag } from "./defrag.js";
import {
  DRIVE_SPECS,
  computeStats,
  createDrive,
  describeDrive,
  filenameAt,
  formatBytes,
  formatCount,
} from "./disk.js";
import { drawMap, drawSwatch } from "./render.js";

const appWindow = document.querySelector("#app-window");
const mapWrap = document.querySelector("#map-wrap");
const mapCanvas = document.querySelector("#map");
const mapSummary = document.querySelector("#map-summary");
const driveSelect = document.querySelector("#drive");
const speedSelect = document.querySelector("#speed");
const statusText = document.querySelector("#status-text");
const progressBar = document.querySelector("#progress-bar");
const progress = document.querySelector("#progress");
const progressReadout = document.querySelector("#progress-readout");
const elapsedInput = document.querySelector("#elapsed");
const currentFile = document.querySelector("#current-file");
const fragLabel = document.querySelector("#frag-label");
const launcher = document.querySelector("#launcher");
const taskWindow = document.querySelector("#task-window");
const taskStart = document.querySelector("#task-start");
const startMenu = document.querySelector("#start-menu");
const taskClock = document.querySelector("#task-clock");
const maxButton = document.querySelector("#max-button");

const buttons = {
  analyze: document.querySelector("#analyze-button"),
  defrag: document.querySelector("#defrag-button"),
  pause: document.querySelector("#pause-button"),
  resume: document.querySelector("#resume-button"),
  stop: document.querySelector("#stop-button"),
  reset: document.querySelector("#reset-button"),
  about: document.querySelector("#about-button"),
};

const dialogs = {
  about: document.querySelector("#about-dialog"),
  analysis: document.querySelector("#analysis-dialog"),
  done: document.querySelector("#done-dialog"),
};

const stats = {
  fs: document.querySelector("#stat-fs"),
  capacity: document.querySelector("#stat-capacity"),
  cluster: document.querySelector("#stat-cluster"),
  used: document.querySelector("#stat-used"),
  free: document.querySelector("#stat-free"),
  frag: document.querySelector("#stat-frag"),
  files: document.querySelector("#stat-files"),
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
let lastSummaryAt = 0;
let previouslyFocused = null;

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

function formatElapsed(ms) {
  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (value) => String(value).padStart(2, "0");
  return pad(hours) + ":" + pad(minutes) + ":" + pad(seconds);
}

function setStatus(text) {
  status = text;
  statusText.textContent = text;
}

function setProgress(ratio) {
  progressRatio = Math.max(0, Math.min(1, ratio));
  const percent = Math.round(progressRatio * 100);
  progressBar.style.width = percent + "%";
  progress.setAttribute("aria-valuenow", String(percent));
  progressReadout.textContent = percent + "%";
}

function busy() {
  return planning || Boolean(session);
}

function syncControls() {
  const active = Boolean(session);
  const paused = Boolean(session && session.paused);
  const running = active && !paused;
  buttons.analyze.disabled = busy();
  buttons.defrag.disabled = busy();
  buttons.pause.disabled = !running;
  buttons.resume.disabled = !paused;
  buttons.stop.disabled = !active;
  driveSelect.disabled = busy();
  appWindow.setAttribute("aria-busy", running ? "true" : "false");
}

function phaseText(phase) {
  if (phase === "analyze") return "Analyzing clusters...";
  if (phase === "relocate") return "Defragmenting files...";
  if (phase === "compact") return "Compacting free space...";
  return "Working...";
}

function redraw() {
  const drive = currentDrive();
  if (!drive || appWindow.hidden) return;
  drawMap(mapCanvas, drive, session ? session.marks : null);
}

function updateSummary(drive, driveStats, extra, force) {
  const text = describeDrive(drive, driveStats, extra);
  const now = performance.now();
  if (!force && text === mapSummary.textContent) return;
  if (!force && mapSummary.textContent && now - lastSummaryAt < 900) return;
  lastSummaryAt = now;
  mapSummary.textContent = text;
}

function updateView(result) {
  const drive = currentDrive();
  const scanning = Boolean(result && result.phase === "analyze" && !result.done);
  const driveStats = computeStats(drive, scanning ? result.scanLimit : drive.totalClusters);
  stats.fs.textContent = drive.filesystem + " · " + drive.volume + " · " + drive.serial;
  stats.capacity.textContent = drive.capacityLabel + " (" + formatCount(drive.totalClusters) + " clusters)";
  stats.cluster.textContent = formatBytes(drive.clusterBytes) + " (simulation)";
  stats.used.textContent = formatCount(driveStats.used) + " clusters (" + formatBytes(driveStats.used * drive.clusterBytes) + ")";
  stats.free.textContent = formatCount(driveStats.free) + " clusters (" + formatBytes(driveStats.free * drive.clusterBytes) + ")";
  fragLabel.textContent = scanning ? "Fragmentation (scanned)" : "Fragmentation";
  const fragValue = scanning ? driveStats.scannedFragmentation : driveStats.fragmentation;
  stats.frag.textContent = fragValue.toFixed(1) + "%";
  stats.files.textContent = formatCount(driveStats.fileCount) + " files, " + formatCount(driveStats.fragmentedFiles) + " fragmented";
  mapWrap.style.setProperty("--map-aspect", drive.cols + " / " + drive.rows);
  if (result && typeof result.elapsed === "number") shownMs = result.elapsed;
  elapsedInput.value = formatElapsed(shownMs);
  if (result && result.filename) filename = result.filename;
  currentFile.value = filename;
  if (result && typeof result.progress === "number") setProgress(result.progress);
  if (session && session.paused) setStatus("Paused.");
  else if (result && result.phase && !result.done) {
    const percent = Math.round((result.progress || 0) * 100);
    setStatus(phaseText(result.phase) + " " + percent + "%");
  }
  redraw();
  updateSummary(drive, computeStats(drive), status, Boolean(result && result.done));
}

function finish(result) {
  if (!session) return;
  const type = session.type;
  const letter = session.letter;
  session = null;
  loop.stop();
  syncControls();
  const drive = drives.get(letter);
  const driveStats = computeStats(drive);
  filename = "";
  currentFile.value = "";
  setProgress(1);
  redraw();
  if (result && result.error) {
    setStatus("Stopped. A safety check failed, and the disk was left as it was.");
    updateSummary(drive, driveStats, status, true);
    return;
  }
  if (type === "analyze") {
    setStatus("Analysis complete.");
    openAnalysis(drive, driveStats);
  } else {
    setStatus("Defragmentation complete.");
    openDone(drive, driveStats);
  }
  updateSummary(drive, driveStats, status, true);
}

function step(budget) {
  if (!session) return { done: true, cancelled: true };
  const drive = drives.get(session.letter);
  session.marks.fill(0);
  if (session.type === "analyze") {
    const start = session.index;
    const end = Math.min(drive.totalClusters, start + budget);
    for (let i = start; i < end; i += 1) session.marks[i] = 1;
    session.index = end;
    const done = session.index >= drive.totalClusters;
    return {
      done,
      phase: "analyze",
      filename: end > start ? filenameAt(drive, end - 1) : "",
      progress: session.index / drive.totalClusters,
      scanLimit: session.index,
    };
  }
  const end = Math.min(session.moves.length, session.index + budget);
  let movedName = "";
  let phase = session.moves.length ? session.moves[Math.min(session.index, session.moves.length - 1)].phase : "relocate";
  try {
    for (let i = session.index; i < end; i += 1) {
      const move = session.moves[i];
      applyPlannedMove(drive, move);
      session.marks[move.from] = 2;
      session.marks[move.to] = 2;
      movedName = drive.files[move.fileId - 1].name;
      phase = move.phase;
    }
  } catch (error) {
    console.error(error);
    return { done: true, error: true, phase, progress: progressRatio };
  }
  session.index = end;
  const done = session.index >= session.moves.length;
  const ratio = session.moves.length === 0 ? 1 : session.index / session.moves.length;
  return { done, phase, filename: movedName, progress: ratio, scanLimit: drive.totalClusters };
}

const loop = createLoop({ step, paint: onPaint });

function onPaint(result) {
  if (!session || result.cancelled) return;
  updateView(result);
  if (result.done) finish(result);
}

function begin(next) {
  const drive = drives.get(next.letter);
  session = {
    type: next.type,
    letter: next.letter,
    index: next.index || 0,
    moves: next.moves || [],
    marks: new Uint8Array(drive.totalClusters),
    paused: false,
  };
  shownMs = 0;
  filename = "";
  setProgress(0);
  syncControls();
  loop.setSpeed(speedSelect.value);
  loop.start();
}

function startAnalyze() {
  if (busy()) return;
  closeDialogs();
  begin({ type: "analyze", letter: currentLetter });
}

function startDefrag() {
  if (busy()) return;
  closeDialogs();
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
      syncControls();
      return;
    }
    begin({ type: "defrag", letter, moves });
    if (!moves.length) {
      onPaint({ done: true, phase: "relocate", progress: 1, filename: "", elapsed: 0 });
    }
  }, 30);
}

function finishCurrentGroup() {
  if (!session || session.type !== "defrag" || session.index <= 0) return;
  const drive = drives.get(session.letter);
  const previous = session.moves[session.index - 1];
  while (session.index < session.moves.length) {
    const next = session.moves[session.index];
    if (next.fileId !== previous.fileId || next.phase !== previous.phase) break;
    applyPlannedMove(drive, next);
    session.index += 1;
  }
}

function stopSession() {
  if (!session) return;
  try {
    finishCurrentGroup();
  } catch (error) {
    console.error(error);
    session = null;
    loop.stop();
    setStatus("Stopped. A safety check failed, and the disk was left as it was.");
    syncControls();
    redraw();
    return;
  }
  session = null;
  loop.stop();
  setStatus("Stopped. The disk was left in a valid state.");
  filename = "";
  currentFile.value = "";
  syncControls();
  updateView(null);
}

function resetDrive() {
  planToken += 1;
  loop.stop();
  session = null;
  planning = false;
  drives.set(currentLetter, createDrive(specByLetter.get(currentLetter), freshSeed()));
  shownMs = 0;
  progressRatio = 0;
  filename = "";
  currentFile.value = "";
  setProgress(0);
  setStatus("Drive reset with a new layout.");
  syncControls();
  updateView(null);
}

function openModal(modal) {
  previouslyFocused = document.activeElement;
  modal.hidden = false;
  const focusTarget = modal.querySelector(".default") || modal.querySelector("button, a");
  if (focusTarget) focusTarget.focus();
}

function closeModal(modal) {
  if (modal.hidden) return;
  modal.hidden = true;
  if (previouslyFocused && previouslyFocused.focus) previouslyFocused.focus();
}

function closeDialogs() {
  closeModal(dialogs.about);
  closeModal(dialogs.analysis);
  closeModal(dialogs.done);
}

function openAbout() {
  startMenu.hidden = true;
  taskStart.setAttribute("aria-expanded", "false");
  openModal(dialogs.about);
}

function openAnalysis(drive, driveStats) {
  document.querySelector("#analysis-body").textContent =
    "Drive " + drive.letter + ": is " + driveStats.fragmentation.toFixed(1) + "% fragmented.\n" +
    driveStats.fragmentedFiles + " of " + driveStats.fileCount + " files are stored in more than one piece.\n" +
    formatCount(driveStats.used) + " clusters are in use and " + formatCount(driveStats.free) + " are free.";
  openModal(dialogs.analysis);
}

function openDone(drive, driveStats) {
  const body = document.querySelector("#done-body");
  if (driveStats.fragmentedFiles === 0) {
    body.textContent =
      "Drive " + drive.letter + ": is fully defragmented.\n" +
      "Free space was gathered where the reserved clusters allowed it.";
  } else {
    body.textContent =
      "Drive " + drive.letter + ": is " + driveStats.fragmentation.toFixed(1) + "% fragmented.\n" +
      driveStats.fragmentedFiles + " files are still in more than one piece because no free run was large enough.\n" +
      "Reserved clusters stayed where they were.";
  }
  openModal(dialogs.done);
}

function setWindowVisible(visible) {
  appWindow.hidden = !visible;
  launcher.hidden = visible;
  taskWindow.setAttribute("aria-pressed", visible ? "true" : "false");
  if (visible) requestAnimationFrame(() => redraw());
}

function toggleMaximize() {
  const maximized = appWindow.classList.toggle("is-maximized");
  maxButton.setAttribute("aria-label", maximized ? "Restore" : "Maximize");
  requestAnimationFrame(() => redraw());
}

function trapTab(event) {
  if (event.key !== "Tab") return;
  const modal = event.currentTarget;
  const items = [...modal.querySelectorAll("button, a[href], select, input")].filter((el) => !el.disabled);
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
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

for (const swatch of document.querySelectorAll(".legend canvas")) {
  drawSwatch(swatch, swatch.dataset.kind);
}

const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
loop.setReduced(motion.matches);
motion.addEventListener("change", () => loop.setReduced(motion.matches));

driveSelect.addEventListener("change", () => {
  if (busy()) {
    driveSelect.value = currentLetter;
    return;
  }
  currentLetter = driveSelect.value;
  shownMs = 0;
  filename = "";
  currentFile.value = "";
  setProgress(0);
  setStatus("Ready.");
  updateView(null);
});

speedSelect.addEventListener("change", () => loop.setSpeed(speedSelect.value));
buttons.analyze.addEventListener("click", startAnalyze);
buttons.defrag.addEventListener("click", startDefrag);
buttons.pause.addEventListener("click", () => {
  if (!session || session.paused) return;
  session.paused = true;
  loop.pause();
  setStatus("Paused.");
  syncControls();
  updateSummary(currentDrive(), computeStats(currentDrive()), status, true);
});
buttons.resume.addEventListener("click", () => {
  if (!session || !session.paused) return;
  session.paused = false;
  loop.resume();
  syncControls();
});
buttons.stop.addEventListener("click", stopSession);
buttons.reset.addEventListener("click", resetDrive);
buttons.about.addEventListener("click", openAbout);
document.querySelector("#start-about").addEventListener("click", openAbout);
document.querySelector("#about-ok").addEventListener("click", () => closeModal(dialogs.about));
document.querySelector("#analysis-close").addEventListener("click", () => closeModal(dialogs.analysis));
document.querySelector("#analysis-defrag").addEventListener("click", () => {
  closeModal(dialogs.analysis);
  startDefrag();
});
document.querySelector("#done-ok").addEventListener("click", () => closeModal(dialogs.done));

document.querySelector("#min-button").addEventListener("click", () => setWindowVisible(false));
document.querySelector("#close-button").addEventListener("click", () => setWindowVisible(false));
maxButton.addEventListener("click", toggleMaximize);
launcher.addEventListener("click", () => setWindowVisible(true));
taskWindow.addEventListener("click", () => setWindowVisible(appWindow.hidden));

taskStart.addEventListener("click", (event) => {
  event.stopPropagation();
  const open = startMenu.hidden;
  startMenu.hidden = !open;
  taskStart.setAttribute("aria-expanded", open ? "true" : "false");
});
startMenu.addEventListener("click", (event) => event.stopPropagation());
document.addEventListener("click", () => {
  startMenu.hidden = true;
  taskStart.setAttribute("aria-expanded", "false");
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (!dialogs.about.hidden) closeModal(dialogs.about);
  else if (!dialogs.analysis.hidden) closeModal(dialogs.analysis);
  else if (!dialogs.done.hidden) closeModal(dialogs.done);
  else if (!startMenu.hidden) {
    startMenu.hidden = true;
    taskStart.setAttribute("aria-expanded", "false");
    taskStart.focus();
  }
});

for (const modal of Object.values(dialogs)) modal.addEventListener("keydown", trapTab);

new ResizeObserver(() => redraw()).observe(mapWrap);
tickClock();
window.setInterval(tickClock, 15000);
syncControls();
updateView(null);
