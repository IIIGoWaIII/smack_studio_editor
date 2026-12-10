// Decisive test: which contentList entry does the game's own baked frame match?
// Composites every entry of the keyframe, places the baked cell at its authored offset,
// and scores mask IoU + mean |dRGB| for each entry.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { buildFrameDraw, inPlaneDegrees, parseTextureIndexBinary, toTopLeftOrigin, type CharacterProject, type TextureEntry } from '../packages/core/src/index';

const dir = process.argv[2]!;
const animName = process.argv[3]!;
const frameArg = Number(process.argv[4] ?? 0);

const project = JSON.parse(readFileSync(join(dir, 'character.txt'), 'utf8')) as CharacterProject;
const anim = project.animations.find((a) => a.name === animName)!;
const raw = await parseTextureIndexBinary(new Uint8Array(readFileSync(join(dir, 'texturesDataBinary.txt'))));
const PNGS = new Map<number, PNG>();
function atlas(p: number) {
  let png = PNGS.get(p);
  if (!png) { png = PNG.sync.read(readFileSync(join(dir, `atlas${p}.png`))); PNGS.set(p, png); }
  return png;
}
const pages = [...new Set(raw.entries.map((e) => e.atlasIndex))].sort((a, b) => a - b);
const index = toTopLeftOrigin(raw, pages.map((p) => atlas(p).height));
function measure(ai: number, r: TextureEntry) {
  const png = atlas(ai);
  let x0 = r.w, y0 = r.h, x1 = -1, y1 = -1;
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    if (png.data[((r.y + y) * png.width + r.x + x) * 4 + 3]! < 8) continue;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  return x1 < x0 ? null : { x0, y0, x1, y1 };
}

const keys: number[] = anim.animationRigKeyframesDict_keys;
const vals: any[] = anim.animationRigKeyframesDict_values;
let ki = keys.findIndex((k) => k === frameArg);
if (ki < 0) ki = 0;
const frame = keys[ki]!;
const cl = vals[ki]?.contentList ?? [];

function composite(contentIdx: number): Uint8ClampedArray | null {
  const a2 = { ...anim, animationRigKeyframesDict_values: vals.map((v: any) => ({ ...v, contentList: (v.contentList ?? []).length ? [v.contentList[Math.min(contentIdx, v.contentList.length - 1)]] : [] })) };
  const draw = buildFrameDraw(project, index, a2, frame, {
    canvasSize: 26, side: 0, kind: 'albedo', tween: false, parentTip: false,
    canvasCenterX: 0, canvasCenterY: 0, extraRotationDeg: 0, depthScale: 1, measure,
  });
  const cell = new Uint8ClampedArray(256 * 256 * 4);
  if (!draw) return cell;
  for (const sprite of draw.sprites) {
    const png = atlas(sprite.atlasIndex);
    const angle = (inPlaneDegrees(sprite.quat) * Math.PI) / 180;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const pvx = ((sprite.pivotX - 128) / 256) * 26, pvy = ((128 - sprite.pivotY) / 256) * 26;
    const bx = sprite.centerX - (pvx * cos - pvy * sin), by = sprite.centerY - (pvx * sin + pvy * cos);
    for (let py = 0; py < 256; py++) for (let px = 0; px < 256; px++) {
      const wx = ((px + 0.5 - 128) / 256) * 26, wy = ((128 - py - 0.5) / 256) * 26;
      const lx = (wx - bx) * cos + (wy - by) * sin, ly = -(wx - bx) * sin + (wy - by) * cos;
      const sx = Math.floor(lx * (256 / 26) + sprite.pivotX), sy = Math.floor(-ly * (256 / 26) + sprite.pivotY);
      if (sx < 0 || sy < 0 || sx >= 256 || sy >= 256) continue;
      const s = ((sprite.texture.y + sy) * png.width + sprite.texture.x + sx) * 4;
      if (png.data[s + 3]! < 128) continue;
      const d = (py * 256 + px) * 4;
      cell[d] = png.data[s]!; cell[d + 1] = png.data[s + 1]!; cell[d + 2] = png.data[s + 2]!; cell[d + 3] = 255;
    }
  }
  return cell;
}

// baked cell placed into a 256 canvas at its authored offset
const bk: number[] = (anim as any).bakedSpriteKeyframesDict_keys ?? [];
const bv: any[] = (anim as any).bakedSpriteKeyframesDict_values ?? [];
let bi = bk.indexOf(frame);
if (bi < 0) bi = 0;
const bakedVal = bv[bi];
const bent = index.byName.get(bakedVal?.uniqueId ?? '');
const bakedCell = new Uint8ClampedArray(256 * 256 * 4);
if (bent) {
  const png = atlas(bent.atlasIndex);
  for (let y = 0; y < bent.h; y++) for (let x = 0; x < bent.w; x++) {
    const s = ((bent.y + y) * png.width + bent.x + x) * 4;
    if (png.data[s + 3]! < 8) continue;
    const cx = Math.round(x + bakedVal.x), cy = Math.round(y + bakedVal.y);
    if (cx < 0 || cy < 0 || cx >= 256 || cy >= 256) continue;
    const d = (cy * 256 + cx) * 4;
    bakedCell[d] = png.data[s]!; bakedCell[d + 1] = png.data[s + 1]!; bakedCell[d + 2] = png.data[s + 2]!; bakedCell[d + 3] = 255;
  }
}

function scoreAt(cell: Uint8ClampedArray, dx: number, dy: number) {
  let inter = 0, cerr = 0, cn = 0;
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const bx = x - dx, by = y - dy;
    if (bx < 0 || by < 0 || bx >= 256 || by >= 256) continue;
    const a = cell[(y * 256 + x) * 4 + 3]! > 8;
    const b = bakedCell[(by * 256 + bx) * 4 + 3]! > 8;
    if (a && b) {
      inter++;
      cerr += Math.abs(cell[(y * 256 + x) * 4]! - bakedCell[(by * 256 + bx) * 4]!) +
        Math.abs(cell[(y * 256 + x) * 4 + 1]! - bakedCell[(by * 256 + bx) * 4 + 1]!) +
        Math.abs(cell[(y * 256 + x) * 4 + 2]! - bakedCell[(by * 256 + bx) * 4 + 2]!);
      cn++;
    }
  }
  return { inter, cerr: cn ? cerr / cn / 3 : 0 };
}
function unionCount(cell: Uint8ClampedArray) {
  let n = 0;
  for (let i = 0; i < 256 * 256; i++) if (cell[i * 4 + 3]! > 8 || bakedCell[i * 4 + 3]! > 8) n++;
  return n;
}

console.log(`${animName}@${frame}: contentList=${cl.length}, baked=${bakedVal?.uniqueId} offset=(${bakedVal?.x},${bakedVal?.y}) cell=${bent?.w}x${bent?.h}`);
for (let ci = 0; ci < cl.length; ci++) {
  const cell = composite(ci);
  const union = unionCount(cell);
  let best = { dx: 0, dy: 0, inter: 0, cerr: 0 };
  for (let dy = -80; dy <= 80; dy++) for (let dx = -80; dx <= 80; dx++) {
    const s = scoreAt(cell, dx, dy);
    if (s.inter > best.inter) best = { dx, dy, inter: s.inter, cerr: s.cerr };
  }
  const iou = best.inter / Math.max(1, union);
  console.log(`  entry[${ci}]: bestIoU=${(iou * 100).toFixed(1)}% at shift=(${best.dx},${best.dy}) meanColorErr=${best.cerr.toFixed(1)} inter=${best.inter} union=${union}`);
}
