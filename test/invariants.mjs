import {
  DRIVE_SPECS,
  buildDrive,
  checkInvariants,
  cloneDrive,
  computeStats,
  createDrive,
  fileSizeSignature,
  moveCluster,
  reservedSignature,
} from "../js/disk.js";
import { applyPlannedMove, diagnoseDefragOutcome, planDefrag } from "../js/defrag.js";

let failed = 0;

function assert(condition, message) {
  if (!condition) {
    failed += 1;
    console.error("FAIL " + message);
  }
}

function assertClean(drive, label) {
  const errors = checkInvariants(drive);
  assert(errors.length === 0, label + ": " + errors.join("; "));
}

function playback(drive, moves) {
  for (const move of moves) applyPlannedMove(drive, move);
}

function expectNoMutation(drive, label) {
  const beforeMap = drive.map.slice();
  const beforeFiles = fileSizeSignature(drive);
  const moves = planDefrag(drive);
  assert(fileSizeSignature(drive) === beforeFiles, label + " plan changed file records");
  for (let i = 0; i < beforeMap.length; i += 1) {
    if (beforeMap[i] !== drive.map[i]) {
      assert(false, label + " plan changed the live map");
      break;
    }
  }
  return moves;
}

for (const spec of DRIVE_SPECS) {
  for (const seed of [1, 2, 7]) {
    const drive = createDrive(spec, seed);
    assertClean(drive, spec.letter + " seed " + seed);
    assert(drive.capacityLabel === spec.capacityLabel, spec.letter + " label");
    assert(drive.files.every((file) => file.name.startsWith(spec.letter + ":")), spec.letter + " paths");
    const reserved = drive.files.filter((file) => !file.movable);
    assert(reserved.length > 0, spec.letter + " has reserved files");
    assert(reserved.every((file) => file.ranges.length === 1), spec.letter + " reserved files start contiguous");
    const stats = computeStats(drive);
    assert(stats.used + stats.free === drive.totalClusters, spec.letter + " counts");
    assert(stats.fragmentation >= 0 && stats.fragmentation <= 100, spec.letter + " percent range");
  }
}

const letters = ["C", "E"];
const fragSamples = { C: [], E: [] };
for (const seed of [1, 2, 3, 4, 5]) {
  for (const letter of letters) {
    const spec = DRIVE_SPECS.find((item) => item.letter === letter);
    fragSamples[letter].push(computeStats(createDrive(spec, seed)).fragmentation);
  }
}
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
assert(mean(fragSamples.C) > mean(fragSamples.E), "C is more fragmented than E (" + mean(fragSamples.C).toFixed(1) + " vs " + mean(fragSamples.E).toFixed(1) + ")");

// 400-drive seed matrix: utilization targets, planner termination, invariants, and idempotency.
for (const spec of DRIVE_SPECS) {
  for (let seed = 1; seed <= 100; seed += 1) {
    const drive = createDrive(spec, seed);
    const before = computeStats(drive);
    const actualUtil = before.used / drive.totalClusters;
    assert(
      Math.abs(actualUtil - spec.usedRatio) <= 0.01,
      spec.letter + " seed " + seed + " utilization " + actualUtil.toFixed(4) + " outside target " + spec.usedRatio
    );
    const reserved = reservedSignature(drive);
    const sizes = fileSizeSignature(drive);
    const moves = seed === 1 ? expectNoMutation(drive, spec.letter) : planDefrag(drive);
    if (seed === 1) {
      const halfway = Math.floor(moves.length / 2);
      for (let i = 0; i < moves.length; i += 1) {
        applyPlannedMove(drive, moves[i]);
        if (i === halfway || i === moves.length - 1 || i % 250 === 0) assertClean(drive, spec.letter + " move " + i);
      }
    } else {
      playback(drive, moves);
      assertClean(drive, spec.letter + " seed " + seed + " defrag");
    }
    assert(reservedSignature(drive) === reserved, spec.letter + " seed " + seed + " reserved clusters moved");
    assert(fileSizeSignature(drive) === sizes, spec.letter + " seed " + seed + " file sizes changed");
    const after = computeStats(drive);
    assert(after.fragmentation <= before.fragmentation + 1e-9, spec.letter + " seed " + seed + " fragmentation rose");
    assert(after.used === before.used && after.free === before.free, spec.letter + " seed " + seed + " used space changed");
    assert(after.fragmentedFiles === 0, spec.letter + " seed " + seed + " left fragmented files: " + after.fragmentedFiles);
    assert(diagnoseDefragOutcome(drive).status === "complete", spec.letter + " seed " + seed + " outcome complete");
    const rerun = planDefrag(drive);
    assert(rerun.length === 0, spec.letter + " seed " + seed + " repeated defrag should be a no-op");
    if (seed === 1) {
      console.log(
        spec.letter + " seed 1: " + before.fragmentation.toFixed(1) + "% -> " + after.fragmentation.toFixed(1) +
        "%  files " + before.fileCount + "  moves " + moves.length + "  clusters " + drive.totalClusters
      );
    }
  }
}

// Regression check for Drive F seeds 1 and 4 (previously left 52.8% and 56.9% fragmented).
for (const seed of [1, 4]) {
  const drive = createDrive(DRIVE_SPECS[3], seed);
  playback(drive, planDefrag(drive));
  assertClean(drive, "F regression seed " + seed);
  assert(computeStats(drive).fragmentedFiles === 0, "F seed " + seed + " fully defragmented");
}

// Error paths: invalid moves fail atomically without corrupting drive invariants.
const atomicDrive = createDrive(DRIVE_SPECS[0], 1);
const atomicBefore = atomicDrive.map.slice();
let threwOccupied = false;
try {
  const usedIdx = atomicDrive.files[2].ranges[0].start;
  const destIdx = atomicDrive.files[3].ranges[0].start;
  moveCluster(atomicDrive, usedIdx, destIdx);
} catch (error) {
  threwOccupied = /in use/.test(error.message);
}
assert(threwOccupied, "moving onto an occupied cluster should throw");
assertClean(atomicDrive, "atomic failure keeps invariants");
assert(atomicDrive.map.every((val, i) => val === atomicBefore[i]), "atomic failure leaves map unchanged");

let threwEmpty = false;
try {
  const emptyIdx = atomicDrive.map.indexOf(0);
  const otherEmpty = atomicDrive.map.indexOf(0, emptyIdx + 1);
  moveCluster(atomicDrive, emptyIdx, otherEmpty);
} catch (error) {
  threwEmpty = /empty/.test(error.message);
}
assert(threwEmpty, "moving an empty cluster should throw");

let threwBounds = false;
try {
  moveCluster(atomicDrive, 0, atomicDrive.totalClusters);
} catch (error) {
  threwBounds = /outside/.test(error.message);
}
assert(threwBounds, "moving outside drive bounds should throw");

// Interrupted playback preserves valid invariants at arbitrary stop points.
const interruptDrive = createDrive(DRIVE_SPECS[3], 4);
const interruptMoves = planDefrag(interruptDrive);
const interruptSizes = fileSizeSignature(interruptDrive);
for (const frac of [0.1, 0.5, 0.9]) {
  const copy = cloneDrive(interruptDrive);
  const stopAt = Math.floor(interruptMoves.length * frac);
  playback(copy, interruptMoves.slice(0, stopAt));
  assertClean(copy, "interrupted at " + frac);
  assert(fileSizeSignature(copy) === interruptSizes, "interrupted sizes preserved at " + frac);
}

function largestFreeRun(map) {
  let best = 0;
  let run = 0;
  for (const id of map) {
    if (id === 0) {
      run += 1;
      if (run > best) best = run;
    } else {
      run = 0;
    }
  }
  return best;
}

const packed = buildDrive({
  cols: 10,
  rows: 1,
  files: [
    { name: "C:\\IO.SYS", movable: false, clusters: [0] },
    { name: "C:\\DATA\\A.DAT", clusters: [1, 2, 8, 9] },
  ],
});
assertClean(packed, "fixture");
const packedMoves = planDefrag(packed);
playback(packed, packedMoves);
assertClean(packed, "fixture after");
assert(packed.files[1].ranges.length === 1, "fragmented file became one piece");
assert(packed.map[0] === 1, "reserved cluster stayed");
const packedLayout = Array.from(packed.map).join(",");
assert(packedLayout === "1,2,2,2,2,0,0,0,0,0", "packed layout " + packedLayout);

const incrementalCompact = buildDrive({
  cols: 8,
  rows: 1,
  files: [
    { name: "C:\\IO.SYS", movable: false, clusters: [0] },
    { name: "C:\\DATA\\A.DAT", clusters: [1, 2, 4, 5] },
    { name: "C:\\DATA\\B.DAT", clusters: [6] },
    { name: "C:\\DATA\\C.DAT", clusters: [7] },
  ],
});
const incrementalMoves = planDefrag(incrementalCompact);
playback(incrementalCompact, incrementalMoves);
assertClean(incrementalCompact, "incremental compact");
assert(incrementalCompact.files[1].ranges.length === 1, "fragmented file closed internal free gap");
assert(Array.from(incrementalCompact.map).join(",") === "1,2,2,2,2,3,4,0", "incremental compact layout");

const stuck = buildDrive({
  cols: 8,
  rows: 1,
  files: [
    { name: "C:\\IO.SYS", movable: false, clusters: [2] },
    { name: "C:\\MSDOS.SYS", movable: false, clusters: [5] },
    { name: "C:\\DATA\\A.DAT", clusters: [0, 3, 4] },
    { name: "C:\\DATA\\B.DAT", clusters: [1] },
    { name: "C:\\DATA\\C.DAT", clusters: [6] },
  ],
});
const stuckBefore = computeStats(stuck).fragmentation;
const stuckMoves = planDefrag(stuck);
playback(stuck, stuckMoves);
assertClean(stuck, "stuck");
assert(computeStats(stuck).fragmentation === stuckBefore, "layout-constrained disk was not pretended into a perfect defrag");
assert(stuck.files[2].ranges.length > 1, "file split across reserved barriers stayed fragmented");
assert(diagnoseDefragOutcome(stuck).status === "layout-constrained", "layout-constrained diagnosis");
assert(fileSizeSignature(stuck).includes("3:"), "file size survived a no-op defrag");

const partial = createDrive(DRIVE_SPECS[0], 3);
const partialReserved = reservedSignature(partial);
const partialSizes = fileSizeSignature(partial);
const partialMoves = planDefrag(partial);
playback(partial, partialMoves.slice(0, 7));
assertClean(partial, "paused mid-move");
assert(reservedSignature(partial) === partialReserved, "pause moved reserved data");
assert(fileSizeSignature(partial) === partialSizes, "pause changed a file size");

let threw = false;
try {
  moveCluster(cloneDrive(stuck), 2, 7);
} catch (error) {
  threw = /reserved/.test(error.message);
}
assert(threw, "moving a reserved cluster should fail");

const analyzed = createDrive(DRIVE_SPECS[1], 4);
const analyzedMap = analyzed.map.slice();
const analyzedSizes = fileSizeSignature(analyzed);
for (let i = 0; i < analyzed.totalClusters; i += 80) {
  computeStats(analyzed, i);
}
assert(fileSizeSignature(analyzed) === analyzedSizes, "analysis changed files");
for (let i = 0; i < analyzedMap.length; i += 1) {
  if (analyzedMap[i] !== analyzed.map[i]) {
    assert(false, "analysis changed the map");
    break;
  }
}

if (failed) {
  console.error(failed + " assertion(s) failed");
  process.exit(1);
}
console.log("All defrag invariants passed.");
