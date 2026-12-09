// Headless verification renderer. Mirrors the app's draw list exactly: same pivot contract
// (26 rig units per 256 px, per-layer pivot on the bone), same full quaternion, same depth
// order. Composites into a 256x256 cell, then upscales with nearest sampling.
//
// usage: npx tsx tools/render-frame.ts <characterDir> <animation> <frame> <out.png> [rest|pose] [outSize]

import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import {
  buildFrameDraw,
  inPlaneDegrees,
  parseTextureIndexBinary,
  parseTextureIndexJson,
  toTopLeftOrigin,
  type CharacterProject,
  type TextureEntry,
  type TextureIndex,
} from '../packages/core/src/index';

const [dir, animName, frameArg, outArg, poseArg, sizeArg] = process.argv.slice(2);
if (!dir || !animName || !frameArg || !outArg) {
  console.error('usage: render-frame <characterDir> <animation> <frame> <out.png> [rest|pose] [outSize]');
  process.exit(1);
}
const frame = Number(frameArg);
const restPose = (poseArg ?? 'pose') === 'rest';
const outSize = Number(sizeArg ?? 768);
const CELL = 256;
const UNITS = 26;

const project = JSON.parse(fs.readFileSync(path.join(dir, 'character.txt'), 'utf8')) as CharacterProject;

async function loadIndex(): Promise<TextureIndex> {
  const bin = path.join(dir, 'texturesDataBinary.txt');
  const json = path.join(dir, 'texturesData.txt');
  if (fs.existsSync(bin)) {
    const raw = await parseTextureIndexBinary(new Uint8Array(fs.readFileSync(bin)));
    const pages = [...new Set(raw.entries.map((e) => e.atlasIndex))].sort((a, b) => a - b);
    const heights = pages.map((p) => {
      const file = path.join(dir, `atlas${p}.png`);
      return PNGS.get(file)?.height ?? 4096;
    });
    return toTopLeftOrigin(raw, heights);
  }
  return parseTextureIndexJson(fs.readFileSync(json, 'utf8'));
}

const PNGS = new Map<string, PNG>();
function atlas(p: number): PNG {
  const file = path.join(dir, `atlas${p}.png`);
  let png = PNGS.get(file);
  if (!png) {
    png = PNG.sync.read(fs.readFileSync(file));
    PNGS.set(file, png);
  }
  return png;
}

const index = await loadIndex();

function measure(atlasIndex: number, rect: TextureEntry): { x0: number; y0: number; x1: number; y1: number } | null {
  const png = atlas(atlasIndex);
  let x0 = rect.w;
  let y0 = rect.h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < rect.h; y++) {
    for (let x = 0; x < rect.w; x++) {
      const a = png.data[((rect.y + y) * png.width + (rect.x + x)) * 4 + 3]!;
      if (a < 8) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 < x0 ? null : { x0, y0, x1, y1 };
}

const anim = project.animations.find((a) => a.name === animName);
if (!anim) {
  console.error(`animation ${animName} not found`);
  process.exit(1);
}

const draw = buildFrameDraw(project, index, anim, frame, {
  canvasSize: UNITS,
  side: 0,
  kind: 'albedo',
  restPose,
  tween: true,
  parentTip: false,
  canvasCenterX: 0,
  canvasCenterY: 0,
  extraRotationDeg: 0,
  depthScale: 1,
  measure,
});
if (!draw) {
  console.error('no draw');
  process.exit(1);
}

const cell = new Uint8ClampedArray(CELL * CELL * 4);

for (const sprite of draw.sprites) {
  const png = atlas(sprite.atlasIndex);
  const angle = (inPlaneDegrees(sprite.quat) * Math.PI) / 180;
  const cos = Math.cos(-angle);
  const sin = Math.sin(-angle);
  const pivotLocalX = ((sprite.pivotX - CELL / 2) / CELL) * UNITS;
  const pivotLocalY = ((CELL / 2 - sprite.pivotY) / CELL) * UNITS;
  const posX = sprite.centerX + (pivotLocalX * Math.cos(angle) - pivotLocalY * Math.sin(angle));
  const posY = sprite.centerY + (pivotLocalX * Math.sin(angle) + pivotLocalY * Math.cos(angle));

  for (let py = 0; py < CELL; py++) {
    for (let px = 0; px < CELL; px++) {
      const wx = ((px + 0.5 - CELL / 2) / CELL) * UNITS;
      const wy = ((CELL / 2 - py - 0.5) / CELL) * UNITS;
      const dx = wx - posX;
      const dy = wy - posY;
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      const cellX = lx + pivotLocalX;
      const cellY = ly + pivotLocalY;
      const u = Math.round((cellX / sprite.width + 0.5) * CELL);
      const v = Math.round((0.5 - cellY / sprite.height) * CELL);
      if (u < 0 || v < 0 || u >= CELL || v >= CELL) continue;
      let sx = sprite.texture.x + u;
      let sy = sprite.texture.y + v;
      const src = png;
      if (sx < 0 || sy < 0 || sx >= src.width || sy >= src.height) continue;
      const s = (sy * src.width + sx) * 4;
      const a = src.data[s + 3]!;
      if (a < 128) continue;
      const d = (py * CELL + px) * 4;
      cell[d] = src.data[s]!;
      cell[d + 1] = src.data[s + 1]!;
      cell[d + 2] = src.data[s + 2]!;
      cell[d + 3] = 255;
    }
  }
}

const out = new PNG({ width: outSize, height: outSize });
const scale = CELL / outSize;
for (let y = 0; y < outSize; y++) {
  for (let x = 0; x < outSize; x++) {
    const sx = Math.floor(x * scale);
    const sy = Math.floor(y * scale);
    const s = (sy * CELL + sx) * 4;
    const d = (y * outSize + x) * 4;
    out.data[d] = cell[s]!;
    out.data[d + 1] = cell[s + 1]!;
    out.data[d + 2] = cell[s + 2]!;
    out.data[d + 3] = cell[s + 3]!;
  }
}
fs.writeFileSync(outArg, PNG.sync.write(out));
console.log(`wrote ${outArg}: ${draw.sprites.length} sprites, ${draw.bones.length} bones, skipped ${draw.skipped.length}`);
