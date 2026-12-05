import { checkInvariants, cloneDrive, fileSizeSignature, moveCluster, reservedSignature } from "./disk.js";

// Simplified defrag. It is not Microsoft's algorithm.
//
// Relocate, largest fragmented movable file first. A file moves only into a
// run of free clusters at least as long as the file. That run is all zeros,
// so it does not overlap the file or any other file. Cluster k of the file
// (in address order) moves to dest + k. Destinations start free and are not
// unmoved sources, so nothing is overwritten, lost, or duplicated. If no run
// is long enough the file is skipped and tried again after a later move opens
// a hole. Files that still do not fit stay fragmented.
//
// Compact, afterwards. A contiguous movable file with free clusters directly
// in front of it jumps left by that whole gap. Reserved files are not movable,
// so a jump cannot cross them. The same left-to-right move order keeps every
// destination free. Free space gathers toward the end of each movable region.
//
// Planning runs on a clone and checks the result. Packing can join free
// clusters into a run a skipped file now fits, so relocate and compact repeat
// until a pass changes nothing. Playback applies those same moves to the live
// drive, which is why pause and stop leave a real layout.

function fileClusters(file) {
  const list = [];
  for (const range of file.ranges) {
    for (let i = 0; i < range.length; i += 1) list.push(range.start + i);
  }
  return list;
}

function findFreeRun(map, length) {
  if (length <= 0) return -1;
  let run = 0;
  for (let i = 0; i < map.length; i += 1) {
    if (map[i] === 0) {
      run += 1;
      if (run === length) return i - length + 1;
    } else {
      run = 0;
    }
  }
  return -1;
}

function relocate(drive, moves) {
  let pending = drive.files
    .filter((file) => file.movable && file.ranges.length > 1)
    .sort((a, b) => b.size - a.size || a.id - b.id)
    .map((file) => file.id);

  let progressed = true;
  while (pending.length && progressed) {
    progressed = false;
    const deferred = [];
    for (const id of pending) {
      const file = drive.files[id - 1];
      if (file.ranges.length < 2) continue;
      const dest = findFreeRun(drive.map, file.size);
      if (dest < 0) {
        deferred.push(id);
        continue;
      }
      const sources = fileClusters(file);
      if (sources.length !== file.size) throw new Error("file size does not match its ranges");
      for (let k = 0; k < sources.length; k += 1) {
        const from = sources[k];
        const to = dest + k;
        moveCluster(drive, from, to);
        moves.push({ phase: "relocate", fileId: id, from, to });
      }
      const landed = file.ranges.length === 1 && file.ranges[0].start === dest && file.ranges[0].length === file.size;
      if (!landed) throw new Error("relocate did not land in one piece");
      progressed = true;
    }
    pending = deferred;
  }
}

function leftmostShiftable(drive) {
  let best = null;
  for (const file of drive.files) {
    if (!file.movable || file.ranges.length !== 1) continue;
    const start = file.ranges[0].start;
    if (start === 0 || drive.map[start - 1] !== 0) continue;
    let gap = 0;
    for (let i = start - 1; i >= 0 && drive.map[i] === 0; i -= 1) gap += 1;
    if (!best || start < best.start) best = { file, start, gap };
  }
  return best;
}

function compact(drive, moves) {
  const limit = drive.files.length + 1;
  for (let pass = 0; pass < limit; pass += 1) {
    const candidate = leftmostShiftable(drive);
    if (!candidate) return;
    const { file, start, gap } = candidate;
    const sources = fileClusters(file);
    for (let k = 0; k < sources.length; k += 1) {
      const from = sources[k];
      const to = from - gap;
      moveCluster(drive, from, to);
      moves.push({ phase: "compact", fileId: file.id, from, to });
    }
    const expected = start - gap;
    const packed = file.ranges.length === 1 && file.ranges[0].start === expected && file.ranges[0].length === file.size;
    if (!packed) throw new Error("compact did not keep the file in one piece");
  }
}

export function planDefrag(drive) {
  const scratch = cloneDrive(drive);
  const reserved = reservedSignature(scratch);
  const sizes = fileSizeSignature(scratch);
  const moves = [];
  // Compacting can join free clusters into a run that a skipped file now fits.
  // Repeat until a pass neither relocates nor slides anything.
  const limit = scratch.files.length * 2 + 2;
  for (let pass = 0; pass < limit; pass += 1) {
    const before = moves.length;
    relocate(scratch, moves);
    compact(scratch, moves);
    if (moves.length === before) break;
  }
  const errors = checkInvariants(scratch);
  if (errors.length) throw new Error(errors.join("; "));
  if (reserved !== reservedSignature(scratch)) throw new Error("reserved clusters moved");
  if (sizes !== fileSizeSignature(scratch)) throw new Error("a file changed size or name");
  return moves;
}

export function applyPlannedMove(drive, move) {
  moveCluster(drive, move.from, move.to);
}
