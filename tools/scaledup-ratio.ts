// Layer canvas vs scaledUp canvas: bbox ratio (zoom factor) and anchor.
// Usage: npx tsx tools/scaledup-ratio.ts <dir>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { readBinaryIndex, type RawEntry } from './textureIndexRaw';

const dir = process.argv[2]!;
const entries = readBinaryIndex(readFileSync(join(dir, 'texturesDataBinary.txt'))).entries;
const cache = new Map<number, PNG>();
const atlas = (i: number) => {
  let p = cache.get(i);
  if (!p) {
    p = PNG.sync.read(readFileSync(join(dir, `atlas${i}.png`)));
    cache.set(i, p);
  }
  return p;
};
function bbox(e: RawEntry) {
  const src = atlas(e.atlasIndex);
  const y = src.height - e.y - e.h;
  let x0 = e.w, y0 = e.h, x1 = -1, y1 = -1;
  for (let yy = 0; yy < e.h; yy++)
    for (let xx = 0; xx < e.w; xx++)
      if (src.data[((y + yy) * src.width + e.x + xx) * 4 + 3]! > 16) {
        if (xx < x0) x0 = xx;
        if (yy < y0) y0 = yy;
        if (xx > x1) x1 = xx;
        if (yy > y1) y1 = yy;
      }
  return x1 < 0 ? null : { x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
const byName = new Map(entries.map((e) => [e.name, e]));
const ratios: Record<string, number> = {};
const anchors: Record<string, number> = {};
let n = 0;
for (const e of entries) {
  const m = /^(.*_\d+)_0$/.exec(e.name);
  if (!m) continue;
  const s = byName.get(`${m[1]}_scaledUp_0`);
  if (!s || e.w !== 256) continue;
  const a = bbox(e);
  const b = bbox(s);
  if (!a || !b) continue;
  const rx = Math.round(b.w / a.w);
  const ry = Math.round(b.h / a.h);
  const key = rx === ry ? `${rx}x` : `${rx}x/${ry}x`;
  ratios[key] = (ratios[key] ?? 0) + 1;
  const anchor = `${b.x0 === 0 ? 'left' : `x${b.x0}`}/${b.y0 === 0 ? 'top' : `y${b.y0}`}`;
  anchors[anchor] = (anchors[anchor] ?? 0) + 1;
  n++;
  if (n <= 10) console.log(`${m[1]}: albedo ${a.w}x${a.h} @(${a.x0},${a.y0})  scaledUp ${b.w}x${b.h} @(${b.x0},${b.y0})  ratio ${key}`);
}
console.log(`\nconfigs measured: ${n}`);
console.log('bbox ratio distribution:', JSON.stringify(ratios));
console.log('scaledUp bbox anchor distribution:', JSON.stringify(anchors));
