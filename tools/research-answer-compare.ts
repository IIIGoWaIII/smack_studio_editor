// Throwaway: score a forced variant (contentList index / config override) against the game's baked frame.
// usage: npx tsx tools/research-answer-compare.ts <dir> <anim> <frame> <variant>
// variant: content0 | contentLast | frontOn | cfg0
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { buildFrameDraw, inPlaneDegrees, parseTextureIndexBinary, toTopLeftOrigin, type CharacterProject, type TextureEntry } from '../packages/core/src/index';

const [dir, animName, frameArg, variant] = process.argv.slice(2);
const frame = Number(frameArg);
const project = JSON.parse(readFileSync(join(dir, 'character.txt'), 'utf8')) as CharacterProject;
const anim = project.animations.find((a) => a.name === animName)!;
const raw = await parseTextureIndexBinary(new Uint8Array(readFileSync(join(dir, 'texturesDataBinary.txt'))));
const pages = [...new Set(raw.entries.map((e) => e.atlasIndex))].sort((a, b) => a - b);
const PNGS = new Map<number, PNG>();
function atlas(p: number) { let x = PNGS.get(p); if (!x) { x = PNG.sync.read(readFileSync(join(dir, `atlas${p}.png`))); PNGS.set(p, x); } return x; }
const index = toTopLeftOrigin(raw, pages.map((p) => atlas(p).height));
function measure(ai: number, r: TextureEntry) {
  const png = atlas(ai); let x0 = r.w, y0 = r.h, x1 = -1, y1 = -1;
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) { if (png.data[((r.y + y) * png.width + r.x + x) * 4 + 3]! < 8) continue; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return x1 < x0 ? null : { x0, y0, x1, y1 };
}
const a2 = { ...anim, animationRigKeyframesDict_values: anim.animationRigKeyframesDict_values.map((v: any) => ({ ...v, contentList: (v.contentList ?? []).length ? [v.contentList[0]] : [] })) } as any;
if (variant === 'contentLast') {
  for (let i = 0; i < a2.animationRigKeyframesDict_values.length; i++) {
    const list = anim.animationRigKeyframesDict_values[i]?.contentList ?? [];
    a2.animationRigKeyframesDict_values[i].contentList = list.length ? [list[list.length - 1]] : [];
  }
}
if (variant === 'frontOn') {
  for (const l of project.animationRigs[0]!.animationRigLayers) {
    const cs = l.configurationList;
    const idx = cs.findIndex((c: any) => /front/i.test(c.name));
    if (idx > 0) { const t = cs[0]!; cs[0] = cs[idx]!; cs[idx] = t; }
  }
}
const draw = buildFrameDraw(project, index, a2, frame, { canvasSize: 26, side: 0, kind: 'albedo', tween: false, parentTip: false, canvasCenterX: 0, canvasCenterY: 0, extraRotationDeg: 0, depthScale: 1, measure })!;
const CELL = 256, UNITS = 26;
const cell = new Uint8ClampedArray(CELL * CELL * 4);
for (const sprite of draw.sprites) {
  const png = atlas(sprite.atlasIndex);
  const angle = (inPlaneDegrees(sprite.quat) * Math.PI) / 180;
  const cos = Math.cos(-angle), sin = Math.sin(-angle);
  const pvx = ((sprite.pivotX - CELL / 2) / CELL) * UNITS, pvy = ((CELL / 2 - sprite.pivotY) / CELL) * UNITS;
  const posX = sprite.centerX + (pvx * Math.cos(angle) - pvy * Math.sin(angle));
  const posY = sprite.centerY + (pvx * Math.sin(angle) + pvy * Math.cos(angle));
  for (let py = 0; py < CELL; py++) for (let px = 0; px < CELL; px++) {
    const wx = ((px + 0.5 - CELL / 2) / CELL) * UNITS, wy = ((CELL / 2 - py - 0.5) / CELL) * UNITS;
    const dx = wx - posX, dy = wy - posY;
    const lx = dx * cos - dy * sin, ly = dx * sin + dy * cos;
    const u = Math.round(((lx + pvx) / sprite.width + 0.5) * CELL), v = Math.round((0.5 - (ly + pvy) / sprite.height) * CELL);
    if (u < 0 || v < 0 || u >= CELL || v >= CELL) continue;
    const s = ((sprite.texture.y + v) * png.width + sprite.texture.x + u) * 4;
    if (png.data[s + 3]! < 128) continue;
    const d = (py * CELL + px) * 4;
    const g = /[?&]grade/.test('grade') || process.env.GRADE === '1';
    const G = [0.94, 0.98, 1.0], L = [3 / 255, 5 / 255, 2 / 255];
    cell[d] = g ? Math.min(255, png.data[s]! * G[0] + L[0] * 255) : png.data[s]!;
    cell[d + 1] = g ? Math.min(255, png.data[s + 1]! * G[1] + L[1] * 255) : png.data[s + 1]!;
    cell[d + 2] = g ? Math.min(255, png.data[s + 2]! * G[2] + L[2] * 255) : png.data[s + 2]!;
    cell[d + 3] = 255;
  }
}
function box(data: Uint8ClampedArray, w: number, h: number, ox = 0, oy = 0) {
  let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[((y + oy) * w + x + ox) * 4 + 3]! > 128) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return x1 < x0 ? null : { x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
const ourBox = box(cell, CELL, CELL)!;
const bk = anim.bakedSpriteKeyframesDict_keys ?? [], bv = anim.bakedSpriteKeyframesDict_values ?? [];
const bi = bk.indexOf(frame);
if (bi < 0) { console.log('no baked frame', frame); process.exit(0); }
const bent = index.byName.get(bv[bi]?.uniqueId ?? '');
if (!bent) { console.log('no baked entry'); process.exit(0); }
const bpng = atlas(bent.atlasIndex);
const baked = new Uint8ClampedArray(bent.w * bent.h * 4);
for (let y = 0; y < bent.h; y++) for (let x = 0; x < bent.w; x++) {
  const s = ((bent.y + y) * bpng.width + bent.x + x) * 4, d = (y * bent.w + x) * 4;
  baked[d] = bpng.data[s]!; baked[d + 1] = bpng.data[s + 1]!; baked[d + 2] = bpng.data[s + 2]!; baked[d + 3] = bpng.data[s + 3]!;
}
const bBox = box(baked, bent.w, bent.h)!;
// Align our bbox centre to the baked bbox centre, compare over baked rect.
const dx = Math.round(bBox.x0 + bBox.w / 2 - (ourBox.x0 + ourBox.w / 2));
const dy = Math.round(bBox.y0 + bBox.h / 2 - (ourBox.y0 + ourBox.h / 2));
let inter = 0, union = 0, same = 0, total = 0, mae = 0;
for (let y = 0; y < bent.h; y++) for (let x = 0; x < bent.w; x++) {
  const bx = baked[((y * bent.w + x) * 4 + 3)]! > 128;
  const ox2 = x - dx, oy2 = y - dy;
  const ours = ox2 >= 0 && oy2 >= 0 && ox2 < CELL && oy2 < CELL && cell[((oy2 * CELL + ox2) * 4 + 3)]! > 128;
  if (bx || ours) union++;
  if (bx && ours) inter++;
  if (bx && ours) {
    const s = ((y * bent.w + x) * 4), os = ((oy2 * CELL + ox2) * 4);
    mae += Math.abs(baked[s]! - cell[os]!) + Math.abs(baked[s + 1]! - cell[os + 1]!) + Math.abs(baked[s + 2]! - cell[os + 2]!);
    total += 3; same++;
  }
}
console.log(`${join(dir, '').split(/[\\/]/).pop()}/${animName}@${frame} ${variant}: ourBox=${ourBox.w}x${ourBox.h} bakedBox=${bBox.w}x${bBox.h} shift=(${dx},${dy}) IoU=${(inter / union).toFixed(4)} overlap=${inter} union=${union} colourMAE=${(mae / Math.max(1, total)).toFixed(2)}`);
const out = new PNG({ width: bent.w, height: bent.h });
for (let y = 0; y < bent.h; y++) for (let x = 0; x < bent.w; x++) {
  const s = (y * bent.w + x) * 4, ox2 = x - dx, oy2 = y - dy;
  const os = (oy2 * CELL + ox2) * 4;
  if (ox2 >= 0 && oy2 >= 0 && ox2 < CELL && oy2 < CELL && cell[os + 3]! > 128) { out.data[s] = cell[os]!; out.data[s + 1] = cell[os + 1]!; out.data[s + 2] = cell[os + 2]!; out.data[s + 3] = 255; }
  else { out.data[s] = 0; out.data[s + 1] = 0; out.data[s + 2] = 0; out.data[s + 3] = 0; }
}
writeFileSync(`C:/Users/rafal/AppData/Local/Temp/opencode/cmp-${variant}.png`, PNG.sync.write(out));
