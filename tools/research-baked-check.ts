// Throwaway: compare our composite using contentList[0] vs [last] against the game's baked frame.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { buildFrameDraw, inPlaneDegrees, parseTextureIndexBinary, toTopLeftOrigin, type CharacterProject, type TextureEntry } from '../packages/core/src/index';

const dir = process.argv[2] ?? 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters/Granite';
const animName = process.argv[3] ?? 'Idle';
const frameArg = Number(process.argv[4] ?? 0);
const project = JSON.parse(readFileSync(join(dir, 'character.txt'), 'utf8')) as CharacterProject;
const anim = project.animations.find((a) => a.name === animName)!;
const raw = await parseTextureIndexBinary(new Uint8Array(readFileSync(join(dir, 'texturesDataBinary.txt'))));
const pages = [...new Set(raw.entries.map((e) => e.atlasIndex))].sort((a, b) => a - b);
const PNGS = new Map<number, PNG>();
function atlas(p: number) {
  let png = PNGS.get(p);
  if (!png) { png = PNG.sync.read(readFileSync(join(dir, `atlas${p}.png`))); PNGS.set(p, png); }
  return png;
}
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
console.log(`${animName} numFrames=${anim.numFrames} keys=${anim.animationRigKeyframesDict_keys.join(',')}`);
const bk = anim.bakedSpriteKeyframesDict_keys ?? [], bv = anim.bakedSpriteKeyframesDict_values ?? [];
console.log('baked keys:', bk.slice(0, 20).join(','), 'n=', bk.length);
const bi = bk.indexOf(frameArg);
if (bi < 0) { console.log('no baked frame at', frameArg, 'using index 0'); }
const baked = bv[Math.max(0, bi)] as any;
console.log('baked value at frame:', baked);
const bent = index.byName.get(baked?.uniqueId ?? '');
console.log('baked entry:', bent);

const vals = anim.animationRigKeyframesDict_values ?? [];
let vi = vals.findIndex((v: any) => (v.contentList ?? []).length > 1);
console.log('first multi-content value index:', vi, 'frames:', anim.animationRigKeyframesDict_keys[vi], 'len:', vals[vi]?.contentList?.length);
if (vi < 0) vi = 0;
const len = vals[vi]?.contentList?.length ?? 1;
function composite(contentIdx: number): Uint8ClampedArray {
  const a2 = { ...anim, animationRigKeyframesDict_values: vals.map((v: any) => ({ ...v, contentList: (v.contentList ?? []).length ? [v.contentList[Math.min(contentIdx, v.contentList.length - 1)]] : [] })) };
  const draw = buildFrameDraw(project, index, a2, anim.animationRigKeyframesDict_keys[vi]!, {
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
function stats(cell: Uint8ClampedArray) {
  let n = 0, sx = 0, sy = 0, minx = 999, maxx = -999, miny = 999, maxy = -999;
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) if (cell[(y * 256 + x) * 4 + 3]! > 8) {
    n++; sx += x; sy += y; minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y);
  }
  return { n, cx: sx / n, cy: sy / n, box: [minx, miny, maxx, maxy] };
}
function save(cell: Uint8ClampedArray, file: string) {
  const png = new PNG({ width: 256, height: 256 });
  png.data = Buffer.from(cell);
  writeFileSync(file, PNG.sync.write(png));
}
for (let ci = 0; ci < len; ci++) {
  const cell = composite(ci);
  const s = stats(cell);
  console.log(`content[${ci}]: opaque=${s.n} centre=(${s.cx.toFixed(2)},${s.cy.toFixed(2)}) box=${s.box.join(',')}`);
  save(cell, `C:/Users/rafal/AppData/Local/Temp/opencode/granite-c${ci}.png`);
}
if (bent) {
  const png = atlas(bent.atlasIndex);
  const crop = new PNG({ width: bent.w, height: bent.h });
  for (let y = 0; y < bent.h; y++) for (let x = 0; x < bent.w; x++) {
    const s = ((bent.y + y) * png.width + bent.x + x) * 4, d = (y * bent.w + x) * 4;
    crop.data[d] = png.data[s]!; crop.data[d + 1] = png.data[s + 1]!; crop.data[d + 2] = png.data[s + 2]!; crop.data[d + 3] = png.data[s + 3]!;
  }
  writeFileSync('C:/Users/rafal/AppData/Local/Temp/opencode/granite-baked.png', PNG.sync.write(crop));
}
if (bent) {
  const png = atlas(bent.atlasIndex);
  let n = 0, sx = 0, sy = 0, minx = 999, maxx = -999, miny = 999, maxy = -999;
  for (let y = 0; y < bent.h; y++) for (let x = 0; x < bent.w; x++) {
    if (png.data[((bent.y + y) * png.width + bent.x + x) * 4 + 3]! < 8) continue;
    n++; sx += x; sy += y; minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y);
  }
  console.log(`baked: opaque=${n} centre=(${sx / n},${sy / n}) box=${[minx, miny, maxx, maxy].join(',')} w=${bent.w} h=${bent.h} offset=(${baked?.x},${baked?.y})`);
}
