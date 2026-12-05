// In-memory pretend drives. This module never reads or writes a real disk.

const PLACEHOLDER = 0xffff;

const RESERVED_PATHS = {
  system: ["\\IO.SYS", "\\MSDOS.SYS", "\\PAGEFILE.SYS", "\\WINDOWS\\SYSTEM\\VMM32.VXD"],
  programs: ["\\RECYCLED\\INFO2", "\\PROGRAM FILES\\COMMON\\SHARED.DLL"],
  data: ["\\RECYCLED\\INFO2", "\\MY DOCUMENTS\\DESKTOP.INI"],
  archive: ["\\RECYCLED\\INFO2", "\\BACKUP\\CATALOG.DAT"],
};

const NAME_POOLS = {
  system: {
    dirs: ["\\WINDOWS\\SYSTEM", "\\WINDOWS", "\\WINDOWS\\TEMP", "\\WINDOWS\\FONTS", "\\WINDOWS\\DESKTOP", "\\MY DOCUMENTS", "\\PROGRAM FILES\\ACCESSORIES"],
    stems: ["KERNEL32", "USER32", "GDI32", "ADVAPI32", "SHELL32", "COMDLG32", "WSOCK32", "MOUSE", "VGA", "MMSYSTEM", "PIFMGR", "EXPLORER", "NOTEPAD", "WORDPAD", "MSPAINT", "CALC", "SOL", "FREECELL", "REGEDIT", "SCANDSKW", "DEFRAG", "SYSTRAY", "TASKMON", "HIMEM", "SMARTDRV", "COMMAND", "EDIT", "ARIAL", "TIMES", "COUR", "BUDGET98", "LETTER", "RECIPES", "MODEM", "SYSTEM", "WIN"],
    exts: ["DLL", "EXE", "DRV", "VXD", "INI", "TTF", "DOC", "XLS", "LOG", "TXT", "COM"],
  },
  programs: {
    dirs: ["\\PROGRAM FILES\\WEBWEAVER", "\\PROGRAM FILES\\TUNESMITH", "\\PROGRAM FILES\\ZIPSTER", "\\PROGRAM FILES\\PIXELPAINT", "\\GAMES\\ASTEROID RUN", "\\GAMES\\CASTLE SIEGE", "\\GAMES\\HOVERBOARD", "\\PROGRAM FILES\\DIALUP"],
    stems: ["WEBWEAVER", "TUNESMITH", "ZIPSTER", "STUDIO", "ASTEROID", "SIEGE", "HOVER", "SETUP", "UNWISE", "README", "LEVELS", "SCORES", "SAVE", "PATCH", "HELP", "DATA", "MUSIC", "SPRITES"],
    exts: ["EXE", "DLL", "HLP", "TXT", "DAT", "SAV", "MID", "BMP", "ZIP"],
  },
  data: {
    dirs: ["\\MY DOCUMENTS\\SCHOOL", "\\MY DOCUMENTS\\LETTERS", "\\MY DOCUMENTS\\PHOTOS", "\\DOWNLOADS", "\\MP3\\MIXTAPE", "\\AUDIO"],
    stems: ["BOOKREPORT", "ESSAY", "NOTES", "LUNCHMENU", "BUDGET", "FAMILY", "VACATION", "SCAN", "TRACK", "MIX", "VOICEMAIL", "README", "DRIVER", "HOMEWORK"],
    exts: ["DOC", "TXT", "XLS", "BMP", "JPG", "MP3", "WAV", "ZIP", "PDF"],
  },
  archive: {
    dirs: ["\\BACKUP\\MAY1998", "\\BACKUP\\AUG1998", "\\VIDEO\\FAMILY", "\\ARCHIVE\\MAIL", "\\ARCHIVE\\DRIVERS", "\\CABINET"],
    stems: ["SYSTEM", "WINDOWS", "MAILBOX", "CLIP", "REEL", "DRIVER", "FULLDISK", "INCREMENTAL", "CATALOG", "PHOTOSET"],
    exts: ["CAB", "ZIP", "AVI", "BAK", "PST", "DAT", "EXE"],
  },
};

export const DRIVE_SPECS = [
  {
    letter: "C",
    capacityLabel: "2.1 GB",
    capacityBytes: Math.round(2.1 * 1024 * 1024 * 1024),
    volume: "WIN98",
    filesystem: "FAT32",
    cols: 48,
    rows: 26,
    usedRatio: 0.76,
    fragmentChance: 0.78,
    reservedRatio: 0.05,
    packBias: 0.2,
    profile: "system",
  },
  {
    letter: "D",
    capacityLabel: "4.3 GB",
    capacityBytes: Math.round(4.3 * 1024 * 1024 * 1024),
    volume: "PROGRAMS",
    filesystem: "FAT32",
    cols: 56,
    rows: 30,
    usedRatio: 0.58,
    fragmentChance: 0.42,
    reservedRatio: 0.02,
    packBias: 0.45,
    profile: "programs",
  },
  {
    letter: "E",
    capacityLabel: "8.4 GB",
    capacityBytes: Math.round(8.4 * 1024 * 1024 * 1024),
    volume: "DATA",
    filesystem: "FAT32",
    cols: 64,
    rows: 32,
    usedRatio: 0.4,
    fragmentChance: 0.18,
    reservedRatio: 0.015,
    packBias: 0.6,
    profile: "data",
  },
  {
    letter: "F",
    capacityLabel: "20 GB",
    capacityBytes: 20 * 1024 * 1024 * 1024,
    volume: "ARCHIVE",
    filesystem: "FAT32",
    cols: 80,
    rows: 36,
    usedRatio: 0.86,
    fragmentChance: 0.7,
    reservedRatio: 0.02,
    packBias: 0.15,
    profile: "archive",
  },
];

export function mulberry32(seed) {
  let state = seed >>> 0;
  return function rand() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function formatBytes(bytes) {
  return bytes.toLocaleString("en-US") + " bytes";
}

export function formatCount(value) {
  return value.toLocaleString("en-US");
}

export function findRuns(map, value) {
  const runs = [];
  let start = -1;
  for (let i = 0; i <= map.length; i += 1) {
    const match = i < map.length && map[i] === value;
    if (match && start < 0) start = i;
    if (!match && start >= 0) {
      runs.push({ start, length: i - start });
      start = -1;
    }
  }
  return runs;
}

function paint(map, start, length, id) {
  for (let i = 0; i < length; i += 1) map[start + i] = id;
}

export function mergeRanges(ranges) {
  const sorted = ranges.map((range) => ({ start: range.start, length: range.length }));
  sorted.sort((a, b) => a.start - b.start);
  const merged = [];
  for (const range of sorted) {
    const prev = merged[merged.length - 1];
    if (prev && prev.start + prev.length === range.start) prev.length += range.length;
    else merged.push(range);
  }
  return merged;
}

export function addCluster(ranges, index) {
  let left = -1;
  let right = -1;
  for (let i = 0; i < ranges.length; i += 1) {
    const range = ranges[i];
    if (range.start + range.length === index) left = i;
    else if (range.start === index + 1) right = i;
  }
  if (left >= 0 && right >= 0) {
    ranges[left].length += 1 + ranges[right].length;
    ranges.splice(right, 1);
    return;
  }
  if (left >= 0) {
    ranges[left].length += 1;
    return;
  }
  if (right >= 0) {
    ranges[right].start -= 1;
    ranges[right].length += 1;
    return;
  }
  let insertAt = 0;
  while (insertAt < ranges.length && ranges[insertAt].start < index) insertAt += 1;
  ranges.splice(insertAt, 0, { start: index, length: 1 });
}

export function removeCluster(ranges, index) {
  for (let i = 0; i < ranges.length; i += 1) {
    const range = ranges[i];
    const end = range.start + range.length;
    if (index < range.start || index >= end) continue;
    if (range.length === 1) {
      ranges.splice(i, 1);
      return;
    }
    if (index === range.start) {
      range.start += 1;
      range.length -= 1;
      return;
    }
    if (index === end - 1) {
      range.length -= 1;
      return;
    }
    const right = { start: index + 1, length: end - (index + 1) };
    range.length = index - range.start;
    ranges.splice(i + 1, 0, right);
    return;
  }
  throw new Error("cluster " + index + " is not in the file ranges");
}

function placeContiguous(map, size, rand, packBias) {
  const runs = findRuns(map, 0).filter((run) => run.length >= size);
  if (!runs.length) return null;
  const run = rand() < packBias ? runs[0] : runs[Math.floor(rand() * runs.length)];
  const slack = run.length - size;
  const offset = rand() < packBias ? 0 : Math.floor(rand() * (slack + 1));
  paint(map, run.start + offset, size, PLACEHOLDER);
  return [{ start: run.start + offset, length: size }];
}

function placePacked(map, size) {
  const runs = findRuns(map, 0).filter((run) => run.length >= size);
  if (!runs.length) return null;
  paint(map, runs[0].start, size, PLACEHOLDER);
  return [{ start: runs[0].start, length: size }];
}

function splitSize(size, rand) {
  const maxParts = Math.min(5, size);
  const parts = 2 + Math.floor(rand() * (maxParts - 1));
  const cuts = [];
  let left = size;
  for (let p = 0; p < parts - 1; p += 1) {
    const slotsLeft = parts - p - 1;
    const max = left - slotsLeft;
    const piece = 1 + Math.floor(rand() * max);
    cuts.push(piece);
    left -= piece;
  }
  cuts.push(left);
  return cuts;
}

function placeFragmented(map, size, rand) {
  if (size < 2) return null;
  const pieces = splitSize(size, rand);
  const placed = [];
  for (const piece of pieces) {
    const runs = findRuns(map, 0).filter((run) => run.length >= piece);
    if (!runs.length) {
      for (const range of placed) paint(map, range.start, range.length, 0);
      return null;
    }
    const run = runs[Math.floor(rand() * runs.length)];
    const slack = run.length - piece;
    const offset = Math.floor(rand() * (slack + 1));
    const start = run.start + offset;
    paint(map, start, piece, PLACEHOLDER);
    placed.push({ start, length: piece });
  }
  return placed;
}

function commitFile(drive, name, movable, ranges) {
  const merged = mergeRanges(ranges);
  const size = merged.reduce((sum, range) => sum + range.length, 0);
  const id = drive.files.length + 1;
  if (id >= PLACEHOLDER) throw new Error("too many files");
  for (const range of merged) {
    for (let i = 0; i < range.length; i += 1) {
      const at = range.start + i;
      if (drive.map[at] !== PLACEHOLDER) throw new Error("file placement was not reserved");
      drive.map[at] = id;
    }
  }
  drive.files.push({ id, name, size, movable, ranges: merged });
}

function reservedSizes(count, parts) {
  const n = Math.min(parts, count);
  const sizes = new Array(n).fill(1);
  sizes[n - 1] += count - n;
  return sizes;
}

function pickSize(rand, profile, remaining, totalClusters) {
  const roll = rand();
  let size;
  if (profile === "system") {
    size = roll < 0.62 ? 1 + Math.floor(rand() * 5) : roll < 0.9 ? 4 + Math.floor(rand() * 14) : 14 + Math.floor(rand() * 28);
  } else if (profile === "programs") {
    size = roll < 0.3 ? 2 + Math.floor(rand() * 8) : roll < 0.8 ? 8 + Math.floor(rand() * 24) : 24 + Math.floor(rand() * 48);
  } else if (profile === "data") {
    size = roll < 0.45 ? 2 + Math.floor(rand() * 8) : roll < 0.85 ? 8 + Math.floor(rand() * 24) : 24 + Math.floor(rand() * 40);
  } else {
    size = roll < 0.2 ? 4 + Math.floor(rand() * 10) : roll < 0.7 ? 12 + Math.floor(rand() * 40) : 40 + Math.floor(rand() * 80);
  }
  const cap = Math.max(6, Math.floor(totalClusters * (profile === "archive" ? 0.07 : 0.045)));
  return Math.max(1, Math.min(size, cap, remaining));
}

function makeName(spec, rand, used, index) {
  const pool = NAME_POOLS[spec.profile];
  if (spec.profile === "system" && rand() < 0.12) {
    const temp = spec.letter + ":\\WINDOWS\\TEMP\\~DF" + String(index).padStart(4, "0") + ".TMP";
    if (!used.has(temp)) {
      used.add(temp);
      return temp;
    }
  }
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const dir = pool.dirs[Math.floor(rand() * pool.dirs.length)];
    let stem = pool.stems[Math.floor(rand() * pool.stems.length)];
    const ext = pool.exts[Math.floor(rand() * pool.exts.length)];
    if (rand() < 0.35) stem += String(1 + Math.floor(rand() * 90));
    const name = spec.letter + ":" + dir + "\\" + stem + "." + ext;
    if (!used.has(name)) {
      used.add(name);
      return name;
    }
  }
  const fallback = spec.letter + ":\\MISC\\FILE" + String(index) + ".DAT";
  used.add(fallback);
  return fallback;
}

function volumeSerial(seed) {
  const hex = (seed >>> 0).toString(16).toUpperCase().padStart(8, "0");
  return hex.slice(0, 4) + "-" + hex.slice(4);
}

export function createDrive(spec, seed) {
  const rand = mulberry32(seed);
  const totalClusters = spec.cols * spec.rows;
  const clusterBytes = Math.max(1, Math.round(spec.capacityBytes / totalClusters));
  const drive = {
    letter: spec.letter,
    volume: spec.volume,
    filesystem: spec.filesystem,
    capacityLabel: spec.capacityLabel,
    clusterBytes,
    capacityBytes: clusterBytes * totalClusters,
    cols: spec.cols,
    rows: spec.rows,
    totalClusters,
    seed: seed >>> 0,
    serial: volumeSerial(seed),
    profile: spec.profile,
    map: new Uint16Array(totalClusters),
    files: [],
  };

  const reservedPaths = RESERVED_PATHS[spec.profile];
  const reservedCount = Math.max(reservedPaths.length, Math.round(totalClusters * spec.reservedRatio));
  const blocks = reservedSizes(reservedCount, reservedPaths.length);
  const usedNames = new Set();
  for (let i = 0; i < blocks.length; i += 1) {
    const ranges = placePacked(drive.map, blocks[i]);
    if (!ranges) throw new Error("could not place reserved files");
    const name = spec.letter + ":" + reservedPaths[i];
    usedNames.add(name);
    commitFile(drive, name, false, ranges);
  }

  const target = Math.min(totalClusters - 1, Math.floor(totalClusters * spec.usedRatio));
  let used = blocks.reduce((sum, size) => sum + size, 0);
  let guard = 0;
  let serial = reservedPaths.length;
  const tryPlace = (sz) => {
    let placedRanges = null;
    if (sz > 1 && rand() < spec.fragmentChance) {
      for (let attempt = 0; attempt < 5 && !placedRanges; attempt += 1) {
        const placed = placeFragmented(drive.map, sz, rand);
        if (!placed) break;
        if (mergeRanges(placed).length > 1) placedRanges = placed;
        else {
          for (const range of placed) paint(drive.map, range.start, range.length, 0);
        }
      }
    }
    if (!placedRanges) placedRanges = placeContiguous(drive.map, sz, rand, spec.packBias);
    return placedRanges;
  };
  while (used < target && guard < target * 4) {
    guard += 1;
    const remaining = target - used;
    const size = pickSize(rand, spec.profile, remaining, totalClusters);
    if (size < 1) break;
    let ranges = tryPlace(size);
    if (!ranges) {
      const freeRuns = findRuns(drive.map, 0);
      if (!freeRuns.length) break;
      const maxRun = freeRuns.reduce((best, run) => Math.max(best, run.length), 0);
      const fallbackSize = Math.min(remaining, maxRun);
      if (fallbackSize < 1) break;
      ranges = tryPlace(fallbackSize);
    }
    if (!ranges) break;
    serial += 1;
    commitFile(drive, makeName(spec, rand, usedNames, serial), true, ranges);
    used += mergeRanges(ranges).reduce((sum, range) => sum + range.length, 0);
  }

  const errors = checkInvariants(drive);
  if (errors.length) throw new Error(errors.join("; "));
  return drive;
}

export function buildDrive(spec) {
  const cols = spec.cols;
  const rows = spec.rows;
  const totalClusters = cols * rows;
  const clusterBytes = spec.clusterBytes || 4096;
  const drive = {
    letter: spec.letter || "C",
    volume: spec.volume || "TEST",
    filesystem: "FAT32",
    capacityLabel: spec.capacityLabel || "test",
    clusterBytes,
    capacityBytes: clusterBytes * totalClusters,
    cols,
    rows,
    totalClusters,
    seed: spec.seed || 1,
    serial: "0000-0001",
    profile: "system",
    map: new Uint16Array(totalClusters),
    files: [],
  };
  for (const draft of spec.files) {
    const id = drive.files.length + 1;
    const ranges = [];
    for (const index of draft.clusters) {
      if (drive.map[index] !== 0) throw new Error("fixture clusters overlap");
      drive.map[index] = id;
      addCluster(ranges, index);
    }
    drive.files.push({
      id,
      name: draft.name,
      size: draft.clusters.length,
      movable: draft.movable !== false,
      ranges,
    });
  }
  return drive;
}

export function cloneDrive(drive) {
  return {
    letter: drive.letter,
    volume: drive.volume,
    filesystem: drive.filesystem,
    capacityLabel: drive.capacityLabel,
    clusterBytes: drive.clusterBytes,
    capacityBytes: drive.capacityBytes,
    cols: drive.cols,
    rows: drive.rows,
    totalClusters: drive.totalClusters,
    seed: drive.seed,
    serial: drive.serial,
    profile: drive.profile,
    map: drive.map.slice(),
    files: drive.files.map((file) => ({
      id: file.id,
      name: file.name,
      size: file.size,
      movable: file.movable,
      ranges: file.ranges.map((range) => ({ start: range.start, length: range.length })),
    })),
  };
}

export function moveCluster(drive, from, to) {
  if (from === to) throw new Error("source and destination are the same cluster");
  if (from < 0 || to < 0 || from >= drive.totalClusters || to >= drive.totalClusters) {
    throw new Error("cluster move is outside the drive");
  }
  const id = drive.map[from];
  if (id === 0) throw new Error("cannot move an empty cluster");
  if (drive.map[to] !== 0) throw new Error("destination cluster is in use");
  const file = drive.files[id - 1];
  if (!file || file.id !== id) throw new Error("cluster map points at a missing file");
  if (!file.movable) throw new Error("reserved clusters cannot move");
  drive.map[to] = id;
  drive.map[from] = 0;
  removeCluster(file.ranges, from);
  addCluster(file.ranges, to);
}

function validateFreeClusters(drive, clusters) {
  if (!Array.isArray(clusters) || clusters.length < 1) {
    throw new Error("at least one cluster is required");
  }
  const seen = new Set();
  for (const idx of clusters) {
    if (!Number.isInteger(idx) || idx < 0 || idx >= drive.totalClusters) {
      throw new Error("cluster index is outside the drive");
    }
    if (seen.has(idx)) throw new Error("duplicate cluster in allocation");
    if (drive.map[idx] !== 0) throw new Error("cluster " + idx + " is already in use");
    seen.add(idx);
  }
}

export function createFile(drive, name, clusters, movable = true) {
  if (typeof name !== "string" || !name.length) throw new Error("file name is required");
  const id = drive.files.length + 1;
  if (id >= PLACEHOLDER) throw new Error("too many files");
  validateFreeClusters(drive, clusters);
  const ranges = [];
  for (const idx of clusters) {
    drive.map[idx] = id;
    addCluster(ranges, idx);
  }
  const file = { id, name, size: clusters.length, movable: Boolean(movable), ranges };
  drive.files.push(file);
  return file;
}

export function deleteFile(drive, fileId) {
  const file = drive.files[fileId - 1];
  if (!file || file.id !== fileId) throw new Error("file does not exist");
  if (!file.movable) throw new Error("reserved files cannot be deleted");
  const freed = [];
  for (const range of file.ranges) {
    for (let i = 0; i < range.length; i += 1) {
      const idx = range.start + i;
      if (drive.map[idx] !== fileId) throw new Error("allocation map mismatch during delete");
      freed.push(idx);
    }
  }
  for (const idx of freed) drive.map[idx] = 0;
  const last = drive.files.pop();
  if (last.id !== fileId) {
    last.id = fileId;
    for (const range of last.ranges) {
      for (let i = 0; i < range.length; i += 1) {
        drive.map[range.start + i] = fileId;
      }
    }
    drive.files[fileId - 1] = last;
  }
  return { id: fileId, name: file.name, size: file.size, clusters: freed };
}

export function expandFile(drive, fileId, extraClusters) {
  const file = drive.files[fileId - 1];
  if (!file || file.id !== fileId) throw new Error("file does not exist");
  if (!file.movable) throw new Error("reserved files cannot be expanded");
  validateFreeClusters(drive, extraClusters);
  for (const idx of extraClusters) {
    drive.map[idx] = fileId;
    addCluster(file.ranges, idx);
  }
  file.size += extraClusters.length;
  return { file, clusters: extraClusters.slice() };
}

export function shrinkFile(drive, fileId, count) {
  const file = drive.files[fileId - 1];
  if (!file || file.id !== fileId) throw new Error("file does not exist");
  if (!file.movable) throw new Error("reserved files cannot be shrunk");
  if (!Number.isInteger(count) || count < 1 || count >= file.size) {
    throw new Error("invalid shrink count");
  }
  const removed = [];
  for (let r = file.ranges.length - 1; r >= 0 && removed.length < count; r -= 1) {
    const range = file.ranges[r];
    for (let i = range.length - 1; i >= 0 && removed.length < count; i -= 1) {
      const idx = range.start + i;
      if (drive.map[idx] !== fileId) throw new Error("allocation map mismatch during shrink");
      removed.push(idx);
    }
  }
  for (const idx of removed) {
    drive.map[idx] = 0;
    removeCluster(file.ranges, idx);
  }
  file.size -= removed.length;
  return { file, clusters: removed };
}

export function filenameAt(drive, index) {
  if (index < 0 || index >= drive.totalClusters) return "";
  const id = drive.map[index];
  if (!id) return "Free space";
  return drive.files[id - 1].name;
}

export function clusterKind(drive, index) {
  const id = drive.map[index];
  if (!id) return "free";
  const file = drive.files[id - 1];
  if (!file.movable) return "reserved";
  if (file.ranges.length > 1) return "fragmented";
  return "contiguous";
}

export function computeStats(drive, scanLimit = drive.totalClusters) {
  let reserved = 0;
  let fragmentedClusters = 0;
  let contiguousClusters = 0;
  let fragmentedFiles = 0;
  for (const file of drive.files) {
    if (!file.movable) {
      reserved += file.size;
    } else if (file.ranges.length > 1) {
      fragmentedFiles += 1;
      fragmentedClusters += file.size;
    } else {
      contiguousClusters += file.size;
    }
  }
  const used = reserved + fragmentedClusters + contiguousClusters;
  const free = drive.totalClusters - used;
  const limit = Math.max(0, Math.min(scanLimit, drive.totalClusters));
  let scannedUsed = 0;
  let scannedFragmented = 0;
  for (let i = 0; i < limit; i += 1) {
    const id = drive.map[i];
    if (!id) continue;
    scannedUsed += 1;
    const file = drive.files[id - 1];
    if (file.movable && file.ranges.length > 1) scannedFragmented += 1;
  }
  return {
    used,
    free,
    reserved,
    contiguousClusters,
    fragmentedClusters,
    fragmentedFiles,
    fileCount: drive.files.length,
    fragmentation: used === 0 ? 0 : (fragmentedClusters / used) * 100,
    scanned: limit,
    scannedFragmentation: scannedUsed === 0 ? 0 : (scannedFragmented / scannedUsed) * 100,
  };
}

export function reservedSignature(drive) {
  const parts = [];
  for (let i = 0; i < drive.map.length; i += 1) {
    const id = drive.map[i];
    if (id && !drive.files[id - 1].movable) parts.push(i + "=" + id);
  }
  return parts.join(",");
}

export function fileSizeSignature(drive) {
  return drive.files.map((file) => file.id + ":" + file.size + ":" + (file.movable ? "m" : "r") + ":" + file.name).join("|");
}

export function checkInvariants(drive) {
  const errors = [];
  if (drive.cols * drive.rows !== drive.totalClusters) errors.push("grid size");
  if (drive.map.length !== drive.totalClusters) errors.push("map length");
  if (drive.clusterBytes * drive.totalClusters !== drive.capacityBytes) errors.push("capacity");
  const seen = new Uint8Array(drive.totalClusters);
  drive.files.forEach((file, index) => {
    if (file.id !== index + 1) errors.push("file id order");
    if (file.size < 1) errors.push("empty file");
    let count = 0;
    let prevEnd = -1;
    for (const range of file.ranges) {
      if (range.length < 1) errors.push("empty range");
      if (range.start < prevEnd) errors.push("ranges out of order");
      if (prevEnd >= 0 && range.start === prevEnd) errors.push("adjacent ranges were not merged");
      prevEnd = range.start + range.length;
      for (let i = 0; i < range.length; i += 1) {
        const at = range.start + i;
        if (at < 0 || at >= drive.totalClusters) {
          errors.push("range outside drive");
          continue;
        }
        if (drive.map[at] !== file.id) errors.push("map does not match " + file.name);
        if (seen[at]) errors.push("cluster owned twice");
        seen[at] = 1;
        count += 1;
      }
    }
    if (count !== file.size) errors.push("size changed for " + file.name);
  });
  for (let i = 0; i < drive.totalClusters; i += 1) {
    const id = drive.map[i];
    if (id === PLACEHOLDER) errors.push("unfinished placement");
    else if (id === 0 && seen[i]) errors.push("free cluster still claimed");
    else if (id !== 0 && !seen[i]) errors.push("orphan cluster");
  }
  const stats = computeStats(drive);
  if (stats.used + stats.free !== drive.totalClusters) errors.push("used and free do not add up");
  if (stats.fragmentedClusters + stats.contiguousClusters + stats.reserved !== stats.used) {
    errors.push("cluster categories do not add up");
  }
  return errors;
}

export function describeDrive(drive, stats, extra) {
  return (
    "Drive " + drive.letter + ": " + drive.capacityLabel +
    ", " + stats.used + " used clusters, " +
    stats.free + " free clusters, " +
    stats.reserved + " reserved clusters, " +
    stats.fragmentedFiles + " fragmented files, " +
    stats.fragmentation.toFixed(1) + "% of used clusters are fragmented. " +
    (extra || "Idle.")
  );
}
