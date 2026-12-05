import {
  computeStats,
  createFile,
  deleteFile,
  expandFile,
  findRuns,
  mulberry32,
  shrinkFile,
} from "./disk.js";

// Simulated Windows 98 background computer activity.
// Every mutation goes through disk.js's atomic helpers so virtual filesystem
// invariants hold before and after every step. Never touches a real disk.

const ACTIVITY_TEMPLATES = {
  system: [
    { dir: "\\WINDOWS\\TEMP", stem: "SETUP", ext: "TMP", label: "Creating temporary files..." },
    { dir: "\\WINDOWS\\TEMPORARY INTERNET FILES", stem: "CACHE", ext: "GIF", label: "Updating browser cache..." },
    { dir: "\\WINDOWS\\TEMPORARY INTERNET FILES", stem: "PAGE", ext: "HTM", label: "Updating browser cache..." },
    { dir: "\\MY DOCUMENTS", stem: "HOMEWORK", ext: "DOC", label: "Saving document..." },
    { dir: "\\MY DOCUMENTS", stem: "HOLIDAY98", ext: "JPG", label: "Saving document..." },
    { dir: "\\DOWNLOADS", stem: "WINAMP_SETUP", ext: "EXE", label: "Downloading file..." },
    { dir: "\\WINDOWS", stem: "SYSTEMCFG", ext: "INI", label: "Modifying configuration files..." },
    { dir: "\\BACKUP", stem: "DOCUMENTS", ext: "BAK", label: "Creating backup copy..." },
  ],
  programs: [
    { dir: "\\GAMES\\QUAKE2\\SAVE", stem: "GAME", ext: "SAV", label: "Saving game data..." },
    { dir: "\\PROGRAM FILES\\WEBWEAVER", stem: "RES", ext: "DLL", label: "Installing application resources..." },
    { dir: "\\PROGRAM FILES\\TUNESMITH", stem: "SKIN", ext: "BMP", label: "Installing application resources..." },
    { dir: "\\DOWNLOADS", stem: "PATCH98", ext: "ZIP", label: "Downloading file..." },
    { dir: "\\WINDOWS\\TEMP", stem: "INST", ext: "TMP", label: "Creating temporary files..." },
    { dir: "\\PROGRAM FILES\\COMMON", stem: "PREFS", ext: "INI", label: "Modifying configuration files..." },
  ],
  data: [
    { dir: "\\MY DOCUMENTS\\LETTERS", stem: "LETTER", ext: "DOC", label: "Saving document..." },
    { dir: "\\MY DOCUMENTS\\PHOTOS", stem: "HOLIDAY98", ext: "JPG", label: "Saving document..." },
    { dir: "\\DOWNLOADS", stem: "TRACK", ext: "MP3", label: "Downloading file..." },
    { dir: "\\WINDOWS\\TEMPORARY INTERNET FILES", stem: "CACHE", ext: "GIF", label: "Updating browser cache..." },
    { dir: "\\BACKUP", stem: "DOCUMENTS", ext: "BAK", label: "Creating backup copy..." },
    { dir: "\\MY DOCUMENTS\\SCHOOL", stem: "NOTES", ext: "TXT", label: "Saving document..." },
  ],
  archive: [
    { dir: "\\BACKUP\\DAILY", stem: "DOCUMENTS", ext: "BAK", label: "Creating backup copy..." },
    { dir: "\\ARCHIVE\\MAIL", stem: "MAILBOX", ext: "PST", label: "Updating mail archive..." },
    { dir: "\\DOWNLOADS", stem: "DRIVER98", ext: "CAB", label: "Downloading file..." },
    { dir: "\\VIDEO\\FAMILY", stem: "CLIP", ext: "AVI", label: "Saving media clip..." },
    { dir: "\\WINDOWS\\TEMP", stem: "CABTMP", ext: "TMP", label: "Creating temporary files..." },
  ],
};

const DELETE_LABELS = [
  "Deleting temporary files...",
  "Clearing browser cache...",
  "Removing old backup copies...",
  "Cleaning up scratch files...",
];

const EXPAND_LABELS = [
  "Saving document...",
  "Updating browser cache...",
  "Saving game data...",
  "Appending log data...",
  "Updating configuration files...",
];

export function utilizationBounds(spec, totalClusters) {
  const minRatio = Math.max(0.25, spec.usedRatio - 0.08);
  const maxRatio = Math.min(0.90, spec.usedRatio + 0.04);
  const minFreeFloor = Math.max(16, Math.round(totalClusters * 0.08));
  return {
    minRatio,
    maxRatio,
    minUsed: Math.floor(totalClusters * minRatio),
    maxUsed: Math.min(totalClusters - minFreeFloor, Math.floor(totalClusters * maxRatio)),
    minFreeFloor,
  };
}

function existingNames(drive) {
  const set = new Set();
  for (const file of drive.files) set.add(file.name);
  return set;
}

function generateActivityFile(drive, spec, rand, counter) {
  const pool = ACTIVITY_TEMPLATES[spec.profile] || ACTIVITY_TEMPLATES.system;
  const template = pool[Math.floor(rand() * pool.length)];
  const used = existingNames(drive);
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const suffix = String((counter + attempt) % 1000).padStart(3, "0");
    const name = spec.letter + ":" + template.dir + "\\" + template.stem + suffix + "." + template.ext;
    if (!used.has(name)) {
      return { name, label: template.label };
    }
  }
  return {
    name: spec.letter + ":\\WINDOWS\\TEMP\\ACT" + String(counter).padStart(5, "0") + ".TMP",
    label: "Creating temporary files...",
  };
}

function maxFileCap(spec, totalClusters) {
  return Math.max(6, Math.floor(totalClusters * (spec.profile === "archive" ? 0.04 : 0.03)));
}

function pickAllocationClusters(drive, desiredSize, rand, preferFragmented) {
  const runs = findRuns(drive.map, 0);
  const totalFree = runs.reduce((sum, run) => sum + run.length, 0);
  if (totalFree < desiredSize || desiredSize < 1) return null;

  // Spread across 2-3 separate free runs when available so new files genuinely fragment.
  if (preferFragmented && runs.length >= 2 && desiredSize >= 2) {
    const chosen = [];
    const remainingRuns = runs.map((r) => ({ start: r.start, length: r.length }));
    // Pick up to 3 distinct runs, biased toward earlier holes + later space.
    const parts = Math.min(3, remainingRuns.length, desiredSize);
    let left = desiredSize;
    for (let p = 0; p < parts && left > 0 && remainingRuns.length > 0; p += 1) {
      const idx = p === 0 ? 0 : Math.floor(rand() * remainingRuns.length);
      const run = remainingRuns.splice(idx, 1)[0];
      const partsLeft = parts - p - 1;
      const takeMax = Math.min(run.length, Math.max(1, left - partsLeft));
      const take = p === parts - 1 ? Math.min(run.length, left) : 1 + Math.floor(rand() * takeMax);
      const offset = run.length > take ? Math.floor(rand() * (run.length - take + 1)) : 0;
      for (let k = 0; k < take; k += 1) chosen.push(run.start + offset + k);
      left -= take;
    }
    if (left > 0) {
      for (const run of remainingRuns) {
        for (let k = 0; k < run.length && left > 0; k += 1) {
          chosen.push(run.start + k);
          left -= 1;
        }
      }
    }
    if (chosen.length === desiredSize) return chosen;
  }

  // Contiguous fallback or single free run.
  const fitting = runs.filter((run) => run.length >= desiredSize);
  if (fitting.length) {
    const run = fitting[Math.floor(rand() * fitting.length)];
    const offset = run.length > desiredSize ? Math.floor(rand() * (run.length - desiredSize + 1)) : 0;
    const chosen = [];
    for (let k = 0; k < desiredSize; k += 1) chosen.push(run.start + offset + k);
    return chosen;
  }

  // Gather across remaining runs in order.
  const chosen = [];
  for (const run of runs) {
    for (let k = 0; k < run.length && chosen.length < desiredSize; k += 1) {
      chosen.push(run.start + k);
    }
  }
  return chosen.length === desiredSize ? chosen : null;
}

function pickExpansionClusters(drive, file, count, rand) {
  const runs = findRuns(drive.map, 0);
  if (!runs.length) return null;
  const lastRange = file.ranges[file.ranges.length - 1];
  const fileEnd = lastRange.start + lastRange.length;
  const fileStart = file.ranges[0].start;

  // Prefer a free run not directly adjacent to the file so expansion genuinely fragments it.
  const nonAdjacent = runs.filter((r) => r.start !== fileEnd && r.start + r.length !== fileStart);
  const pool = nonAdjacent.length ? nonAdjacent : runs;
  const fitting = pool.filter((r) => r.length >= count);
  if (fitting.length) {
    const run = fitting[Math.floor(rand() * fitting.length)];
    const offset = run.length > count ? Math.floor(rand() * (run.length - count + 1)) : 0;
    const chosen = [];
    for (let k = 0; k < count; k += 1) chosen.push(run.start + offset + k);
    return chosen;
  }
  // Gather up to count clusters from available runs.
  const chosen = [];
  for (const run of pool) {
    for (let k = 0; k < run.length && chosen.length < count; k += 1) {
      chosen.push(run.start + k);
    }
  }
  return chosen.length >= 1 ? chosen : null;
}

export function createActivityGenerator(spec, seed) {
  const rand = mulberry32(seed);
  let counter = 1;

  function pickDeleteTarget(drive) {
    const movable = drive.files.filter((file) => file.movable);
    if (movable.length <= 4) return null;
    // Sort by starting cluster and prefer files in the interior so deleting opens scattered gaps.
    movable.sort((a, b) => a.ranges[0].start - b.ranges[0].start);
    const low = Math.floor(movable.length * 0.15);
    const high = Math.max(low + 1, Math.floor(movable.length * 0.85));
    const candidates = movable.slice(low, high);
    const pool = candidates.length ? candidates : movable;
    return pool[Math.floor(rand() * pool.length)];
  }

  function pickExpandTarget(drive, cap) {
    const candidates = drive.files.filter((file) => file.movable && file.size < cap);
    if (!candidates.length) return null;
    // Prefer contiguous files so expanding into a nonadjacent hole creates new fragmentation.
    const contiguous = candidates.filter((file) => file.ranges.length === 1);
    const pool = contiguous.length ? contiguous : candidates;
    return pool[Math.floor(rand() * pool.length)];
  }

  function pickShrinkTarget(drive) {
    const candidates = drive.files.filter((file) => file.movable && file.size >= 4);
    if (!candidates.length) return null;
    return candidates[Math.floor(rand() * candidates.length)];
  }

  return {
    planBatch(drive) {
      const stats = computeStats(drive);
      const bounds = utilizationBounds(spec, drive.totalClusters);
      const batch = [];
      if (stats.used >= bounds.maxUsed) {
        batch.push("delete", "delete", "shrink", "create", "expand");
      } else if (stats.used <= bounds.minUsed) {
        batch.push("delete", "create", "expand", "create", "expand");
      } else {
        batch.push("delete", "delete", "expand", "create", "expand", "create");
      }
      return batch;
    },

    applyStep(drive, intent) {
      const stats = computeStats(drive);
      const bounds = utilizationBounds(spec, drive.totalClusters);
      const cap = maxFileCap(spec, drive.totalClusters);

      // Enforce utilization guardrails before mutating.
      let action = intent;
      if ((action === "create" || action === "expand") && (stats.used >= bounds.maxUsed || stats.free <= bounds.minFreeFloor)) {
        action = "delete";
      }
      if ((action === "delete" || action === "shrink") && stats.used <= bounds.minUsed) {
        action = "create";
      }

      try {
        if (action === "delete") {
          const target = pickDeleteTarget(drive);
          if (!target) {
            return { ok: false, skipped: true, kind: "idle", statusText: "Waiting for disk activity...", filename: "", clusters: [], deltaClusters: 0 };
          }
          const result = deleteFile(drive, target.id);
          const label = DELETE_LABELS[Math.floor(rand() * DELETE_LABELS.length)];
          return {
            ok: true,
            kind: "delete",
            statusText: label,
            filename: result.name,
            clusters: result.clusters,
            deltaClusters: -result.size,
          };
        }

        if (action === "shrink") {
          const target = pickShrinkTarget(drive);
          if (!target) {
            return { ok: false, skipped: true, kind: "idle", statusText: "Waiting for disk activity...", filename: "", clusters: [], deltaClusters: 0 };
          }
          const trim = 1 + Math.floor(rand() * Math.min(6, target.size - 2));
          const result = shrinkFile(drive, target.id, trim);
          return {
            ok: true,
            kind: "modify",
            statusText: "Trimming temporary files...",
            filename: result.file.name,
            clusters: result.clusters,
            deltaClusters: -result.clusters.length,
          };
        }

        if (action === "expand") {
          const headroom = Math.min(bounds.maxUsed - stats.used, stats.free - bounds.minFreeFloor);
          const target = pickExpandTarget(drive, cap);
          if (!target || headroom < 1) {
            return { ok: false, skipped: true, kind: "idle", statusText: "Waiting for disk activity...", filename: "", clusters: [], deltaClusters: 0 };
          }
          const growMax = Math.min(headroom, cap - target.size, spec.profile === "archive" ? 16 : 8);
          const grow = Math.max(1, 1 + Math.floor(rand() * Math.max(1, growMax)));
          const extra = pickExpansionClusters(drive, target, grow, rand);
          if (!extra || !extra.length) {
            return { ok: false, skipped: true, kind: "idle", statusText: "Waiting for disk activity...", filename: "", clusters: [], deltaClusters: 0 };
          }
          const result = expandFile(drive, target.id, extra);
          const label = EXPAND_LABELS[Math.floor(rand() * EXPAND_LABELS.length)];
          return {
            ok: true,
            kind: "modify",
            statusText: label,
            filename: result.file.name,
            clusters: result.clusters,
            deltaClusters: result.clusters.length,
          };
        }

        if (action === "create") {
          const headroom = Math.min(bounds.maxUsed - stats.used, stats.free - bounds.minFreeFloor);
          if (headroom < 2) {
            return { ok: false, skipped: true, kind: "idle", statusText: "Waiting for disk activity...", filename: "", clusters: [], deltaClusters: 0 };
          }
          const maxSize = Math.min(headroom, cap, spec.profile === "archive" ? 36 : 18);
          const minSize = Math.min(maxSize, spec.profile === "archive" ? 6 : 2);
          const size = minSize + Math.floor(rand() * (maxSize - minSize + 1));
          const clusters = pickAllocationClusters(drive, size, rand, true);
          if (!clusters) {
            return { ok: false, skipped: true, kind: "idle", statusText: "Waiting for disk activity...", filename: "", clusters: [], deltaClusters: 0 };
          }
          counter += 1;
          const info = generateActivityFile(drive, spec, rand, counter);
          const file = createFile(drive, info.name, clusters, true);
          return {
            ok: true,
            kind: "create",
            statusText: info.label,
            filename: file.name,
            clusters,
            deltaClusters: file.size,
          };
        }
      } catch (error) {
        console.error("Activity step skipped:", error);
        return {
          ok: false,
          error: true,
          errorDetail: error.message,
          kind: "idle",
          statusText: "Waiting for disk activity...",
          filename: "",
          clusters: [],
          deltaClusters: 0,
        };
      }

      return { ok: false, skipped: true, kind: "idle", statusText: "Waiting for disk activity...", filename: "", clusters: [], deltaClusters: 0 };
    },
  };
}
