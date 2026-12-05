import { createActivityGenerator, utilizationBounds } from "../js/activity.js";
import { applyPlannedMove, planDefrag } from "../js/defrag.js";
import {
  DRIVE_SPECS,
  buildDrive,
  checkInvariants,
  computeStats,
  createDrive,
  createFile,
  deleteFile,
  expandFile,
  reservedSignature,
  shrinkFile,
} from "../js/disk.js";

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

// 1. Atomic disk mutation helpers: createFile, expandFile, shrinkFile, deleteFile.
{
  const drive = buildDrive({
    cols: 12,
    rows: 1,
    files: [
      { name: "C:\\IO.SYS", movable: false, clusters: [0, 1] },
      { name: "C:\\DATA\\A.DAT", clusters: [2, 3] },
      { name: "C:\\DATA\\B.DAT", clusters: [6, 7] },
    ],
  });
  const resBefore = reservedSignature(drive);

  // Create fragmented file across [4, 5] and [9, 10].
  const created = createFile(drive, "C:\\WINDOWS\\TEMP\\SETUP001.TMP", [4, 5, 9, 10]);
  assert(created.id === 4 && created.ranges.length === 2, "createFile created fragmented file");
  assertClean(drive, "after createFile");

  // Expand existing contiguous file into nonadjacent cluster 11 -> becomes fragmented.
  expandFile(drive, 2, [11]);
  assert(drive.files[1].size === 3 && drive.files[1].ranges.length === 2, "expandFile fragmented target");
  assertClean(drive, "after expandFile");

  // Shrink file.
  shrinkFile(drive, 4, 2);
  assert(drive.files[3].size === 2, "shrinkFile reduced size");
  assertClean(drive, "after shrinkFile");

  // Delete middle file (id 2) -> swap-with-last compacts IDs cleanly.
  deleteFile(drive, 2);
  assert(drive.files.length === 3, "deleteFile reduced file count");
  assert(drive.files.every((f, idx) => f.id === idx + 1), "deleteFile preserved contiguous IDs");
  assert(reservedSignature(drive) === resBefore, "deleteFile preserved reserved files");
  assertClean(drive, "after deleteFile");

  // Reserved-file protection.
  let threwDel = false;
  try { deleteFile(drive, 1); } catch (e) { threwDel = /reserved/.test(e.message); }
  assert(threwDel, "cannot delete reserved file");

  let threwExp = false;
  try { expandFile(drive, 1, [8]); } catch (e) { threwExp = /reserved/.test(e.message); }
  assert(threwExp, "cannot expand reserved file");

  let threwShr = false;
  try { shrinkFile(drive, 1, 1); } catch (e) { threwShr = /reserved/.test(e.message); }
  assert(threwShr, "cannot shrink reserved file");

  // Atomic failure on occupied cluster does not mutate map.
  const snap = drive.map.slice();
  let threwOcc = false;
  try { createFile(drive, "C:\\BAD.TMP", [8, 0]); } catch (e) { threwOcc = /in use/.test(e.message); }
  assert(threwOcc, "createFile fails on occupied cluster");
  assert(drive.map.every((v, i) => v === snap[i]), "failed createFile leaves map untouched");
  assertClean(drive, "after failed createFile");
}

// 2. Deterministic seeded activity produces identical outcomes.
{
  const spec = DRIVE_SPECS[0];
  const d1 = createDrive(spec, 7);
  const d2 = createDrive(spec, 7);
  const g1 = createActivityGenerator(spec, 42);
  const g2 = createActivityGenerator(spec, 42);
  const b1 = g1.planBatch(d1);
  const b2 = g2.planBatch(d2);
  assert(b1.join(",") === b2.join(","), "seeded planBatch is deterministic");
  for (let i = 0; i < b1.length; i += 1) {
    const r1 = g1.applyStep(d1, b1[i]);
    const r2 = g2.applyStep(d2, b2[i]);
    assert(r1.kind === r2.kind && r1.filename === r2.filename, "seeded applyStep matches at " + i);
  }
  assert(d1.map.every((v, i) => v === d2.map[i]), "seeded activity leaves identical map");
}

// 3. Multi-cycle Endless simulation: 120 consecutive cycles across all 4 drives (480 cycles total).
for (const spec of DRIVE_SPECS) {
  const drive = createDrive(spec, 1);
  const resSig = reservedSignature(drive);
  const act = createActivityGenerator(spec, 100 + spec.letter.charCodeAt(0));
  const bounds = utilizationBounds(spec, drive.totalClusters);
  let minUtil = 1;
  let maxUtil = 0;
  let maxFiles = 0;
  let totalMoves = 0;
  let zeroMoveCycles = 0;
  let fragCycles = 0;

  for (let cycle = 1; cycle <= 120; cycle += 1) {
    const moves = planDefrag(drive);
    if (moves.length === 0) zeroMoveCycles += 1;
    totalMoves += moves.length;
    for (const move of moves) applyPlannedMove(drive, move);
    assertClean(drive, spec.letter + " cycle " + cycle + " defrag");
    assert(reservedSignature(drive) === resSig, spec.letter + " cycle " + cycle + " reserved moved");

    const batch = act.planBatch(drive);
    for (const intent of batch) {
      act.applyStep(drive, intent);
      assertClean(drive, spec.letter + " cycle " + cycle + " activity");
    }
    const stats = computeStats(drive);
    const util = stats.used / drive.totalClusters;
    if (util < minUtil) minUtil = util;
    if (util > maxUtil) maxUtil = util;
    if (drive.files.length > maxFiles) maxFiles = drive.files.length;
    if (stats.fragmentedFiles > 0) fragCycles += 1;
  }

  // Allow small single-file overshoot tolerance (±4%) when deleting/creating a large file.
  assert(minUtil >= bounds.minRatio - 0.05, spec.letter + " min util too low: " + minUtil.toFixed(3));
  assert(maxUtil <= bounds.maxRatio + 0.01, spec.letter + " max util too high: " + maxUtil.toFixed(3));
  assert(maxFiles < 0xffff && maxFiles <= drive.totalClusters, spec.letter + " file IDs stayed bounded: " + maxFiles);
  assert(fragCycles >= 100, spec.letter + " created fragmentation in " + fragCycles + "/120 cycles");
  assert(zeroMoveCycles <= 5, spec.letter + " had too many zero-move cycles: " + zeroMoveCycles);
  console.log(
    spec.letter + " 120-cycle: util " + (minUtil * 100).toFixed(1) + "%-" + (maxUtil * 100).toFixed(1) +
    "%  maxFiles " + maxFiles + "  fragCycles " + fragCycles + "/120  zeroMoves " + zeroMoveCycles +
    "  avgMoves " + (totalMoves / 120).toFixed(1)
  );
}

// 4. Extended 500-cycle stability test on Drive C.
{
  const spec = DRIVE_SPECS[0];
  const drive = createDrive(spec, 3);
  const resSig = reservedSignature(drive);
  const act = createActivityGenerator(spec, 999);
  let maxFiles = 0;
  let totalMoves = 0;
  for (let cycle = 1; cycle <= 500; cycle += 1) {
    const moves = planDefrag(drive);
    totalMoves += moves.length;
    for (const move of moves) applyPlannedMove(drive, move);
    const batch = act.planBatch(drive);
    for (const intent of batch) act.applyStep(drive, intent);
    if (drive.files.length > maxFiles) maxFiles = drive.files.length;
    if (cycle % 50 === 0) assertClean(drive, "C 500-cycle check " + cycle);
  }
  assertClean(drive, "C 500-cycle final");
  assert(reservedSignature(drive) === resSig, "C 500-cycle reserved intact");
  assert(maxFiles <= 250, "C 500-cycle file count bounded: " + maxFiles);
  console.log("C 500-cycle extended: maxFiles " + maxFiles + "  totalMoves " + totalMoves);
}

if (failed) {
  console.error(failed + " activity assertion(s) failed");
  process.exit(1);
}
console.log("All virtual activity and multi-cycle tests passed.");
