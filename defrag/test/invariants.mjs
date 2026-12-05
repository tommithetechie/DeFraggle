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
import { applyPlannedMove, planDefrag } from "../js/defrag.js";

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

for (const spec of DRIVE_SPECS) {
  const drive = createDrive(spec, 1);
  const before = computeStats(drive);
  const reserved = reservedSignature(drive);
  const sizes = fileSizeSignature(drive);
  const other = createDrive(DRIVE_SPECS[0], 99);
  const otherMap = other.map.slice();
  const moves = expectNoMutation(drive, spec.letter);
  const halfway = Math.floor(moves.length / 2);
  for (let i = 0; i < moves.length; i += 1) {
    applyPlannedMove(drive, moves[i]);
    if (i === halfway || i === moves.length - 1 || i % 250 === 0) assertClean(drive, spec.letter + " move " + i);
  }
  assert(reservedSignature(drive) === reserved, spec.letter + " reserved clusters moved");
  assert(fileSizeSignature(drive) === sizes, spec.letter + " file sizes changed");
  const after = computeStats(drive);
  assert(after.fragmentation <= before.fragmentation + 1e-9, spec.letter + " fragmentation rose from " + before.fragmentation + " to " + after.fragmentation);
  assert(after.used === before.used && after.free === before.free, spec.letter + " used space changed");
  for (let i = 0; i < otherMap.length; i += 1) {
    if (otherMap[i] !== other.map[i]) {
      assert(false, "another drive changed during " + spec.letter);
      break;
    }
  }
  const largestFree = largestFreeRun(drive.map);
  for (const file of drive.files) {
    if (file.movable && file.ranges.length > 1) {
      assert(file.size > largestFree, spec.letter + " left " + file.name + " fragmented beside a free run of " + largestFree);
    }
    if (file.movable && file.ranges.length === 1 && file.ranges[0].start > 0) {
      assert(drive.map[file.ranges[0].start - 1] !== 0, spec.letter + " left a hole before " + file.name);
    }
  }
  console.log(
    spec.letter + " seed 1: " + before.fragmentation.toFixed(1) + "% -> " + after.fragmentation.toFixed(1) +
    "%  files " + before.fileCount + "  moves " + moves.length + "  clusters " + drive.totalClusters
  );
}

for (const spec of DRIVE_SPECS) {
  for (const seed of [2, 3, 4, 5, 6]) {
    const drive = createDrive(spec, seed);
    playback(drive, planDefrag(drive));
    assertClean(drive, spec.letter + " seed " + seed + " defrag");
    const room = largestFreeRun(drive.map);
    for (const file of drive.files) {
      if (!file.movable || file.ranges.length < 2) continue;
      assert(file.size > room, spec.letter + " seed " + seed + " could still place " + file.name);
    }
  }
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

const stuck = buildDrive({
  cols: 8,
  rows: 1,
  files: [
    { name: "C:\\IO.SYS", movable: false, clusters: [0] },
    { name: "C:\\DATA\\A.DAT", clusters: [1, 2, 4, 5] },
    { name: "C:\\DATA\\B.DAT", clusters: [6] },
    { name: "C:\\DATA\\C.DAT", clusters: [7] },
  ],
});
const stuckBefore = computeStats(stuck).fragmentation;
const stuckMoves = planDefrag(stuck);
playback(stuck, stuckMoves);
assertClean(stuck, "stuck");
assert(computeStats(stuck).fragmentation === stuckBefore, "full disk was not pretended into a perfect defrag");
assert(stuck.files[1].ranges.length > 1, "unsplittable file stayed fragmented");
assert(fileSizeSignature(stuck).includes("4:"), "file size survived a no-op defrag");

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
  moveCluster(cloneDrive(stuck), 0, 3);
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
