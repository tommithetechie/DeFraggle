import { clusterKind } from "./disk.js";

export const PALETTE = {
  free: "#ffffff",
  contiguous: "#000080",
  fragmented: "#c00000",
  reserved: "#808080",
  moving: "#008000",
  analyzing: "#f0c800",
};

const KINDS = ["free", "contiguous", "fragmented", "reserved", "moving", "analyzing"];
const sprites = new Map();

function paintKind(ctx, kind, size) {
  ctx.fillStyle = PALETTE[kind];
  ctx.fillRect(0, 0, size, size);
  // Suppress decorative patterns below 3px so 1px/2px cells keep their solid base color.
  if (size < 3) return;
  if (kind === "free") {
    if (size < 4) return;
    ctx.fillStyle = "#c0c0c0";
    ctx.fillRect(0, 0, size, 1);
    ctx.fillRect(0, 0, 1, size);
    return;
  }
  if (kind === "fragmented") {
    if (size < 4) return;
    ctx.fillStyle = "#ffd24a";
    for (let y = 0; y < size; y += 1) ctx.fillRect((y * 2) % size, y, 1, 1);
    return;
  }
  if (kind === "reserved") {
    ctx.fillStyle = "#202020";
    for (let i = 0; i < size; i += 2) {
      ctx.fillRect(i, i, 1, 1);
      ctx.fillRect(size - 1 - i, i, 1, 1);
    }
    return;
  }
  if (kind === "moving") {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, Math.floor(size / 2), size, 1);
    return;
  }
  if (kind === "analyzing") {
    ctx.fillStyle = "#202020";
    const center = Math.floor(size / 2);
    ctx.fillRect(center, center, 1, 1);
  }
}

function sprite(kind, size) {
  const key = kind + ":" + size;
  const cached = sprites.get(key);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  paintKind(ctx, kind, size);
  sprites.set(key, canvas);
  return canvas;
}

export function drawSwatch(canvas, kind) {
  const cssSize = 14;
  const dpr = Math.max(1, Math.round(window.devicePixelRatio || 1));
  const size = cssSize * dpr;
  if (canvas.width !== size || canvas.height !== size) {
    canvas.width = size;
    canvas.height = size;
  }
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(sprite(kind, size), 0, 0);
}

export function drawMap(canvas, drive, marks) {
  const bounds = canvas.getBoundingClientRect();
  if (bounds.width < 2 || bounds.height < 2) return;
  const dpr = window.devicePixelRatio || 1;
  const width = Math.max(1, Math.floor(bounds.width * dpr));
  const height = Math.max(1, Math.floor(bounds.height * dpr));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext("2d", { alpha: false });
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = "#bdbdbd";
  ctx.fillRect(0, 0, width, height);

  const cols = drive.cols;
  const rows = drive.rows;
  const pitchX = Math.floor(width / cols);
  const pitchY = Math.floor(height / rows);
  const gap = pitchX > 3 && pitchY > 3 ? 1 : 0;
  const cell = Math.max(1, Math.min(pitchX, pitchY) - gap);
  const step = cell + gap;
  const originX = Math.floor((width - (cols * step - gap)) / 2);
  const originY = Math.floor((height - (rows * step - gap)) / 2);
  const tiles = {};
  for (const kind of KINDS) tiles[kind] = sprite(kind, cell);

  const files = drive.files;
  const map = drive.map;
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const index = row * cols + col;
      let kind = clusterKind({ map, files }, index);
      if (marks && marks[index] === 1) kind = "analyzing";
      else if (marks && marks[index] === 2) kind = "moving";
      ctx.drawImage(tiles[kind], originX + col * step, originY + row * step);
    }
  }
}
