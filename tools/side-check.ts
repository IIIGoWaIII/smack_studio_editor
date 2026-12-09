// Side 0 vs side 1 relationship for layer canvases (mirror check).
// Usage: npx tsx tools/side-check.ts <dir>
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
function rgba(e: RawEntry) {
  const src = atlas(e.atlasIndex);
  const y = src.height - e.y - e.h;
  const out = new Uint8Array(e.w * e.h * 4);
  for (let yy = 0; yy < e.h; yy++)
    for (let xx = 0; xx < e.w; xx++) {
      const s = ((y + yy) * src.width + e.x + xx) * 4;
      const d = (yy * e.w + xx) * 4;
      out[d] = src.data[s]!;
      out[d + 1] = src.data[s + 1]!;
      out[d + 2] = src.data[s + 2]!;
      out[d + 3] = src.data[s + 3]!;
    }
  return out;
}
function mask(a: Uint8Array) {
  const m = new Uint8Array(a.length / 4);
  for (let i = 0; i < m.length; i++) m[i] = a[i * 4 + 3]! > 16 ? 1 : 0;
  return m;
}
function flipX(m: Uint8Array, w: number, h: number) {
  const o = new Uint8Array(m.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[y * w + x] = m[y * w + (w - 1 - x)]!;
  return o;
}
function iou(a: Uint8Array, b: Uint8Array) {
  let i = 0;
  let u = 0;
  for (let k = 0; k < a.length; k++) {
    if (a[k] && b[k]) i++;
    if (a[k] || b[k]) u++;
  }
  return u ? i / u : 0;
}
const byName = new Map(entries.map((e) => [e.name, e]));
let same = 0;
let mirrored = 0;
let other = 0;
const rows: string[] = [];
for (const e of entries) {
  if (!/_\d+_0$/.test(e.name)) continue;
  const other1 = byName.get(e.name.replace(/_0$/, '_1'));
  if (!other1) continue;
  const a = mask(rgba(e));
  const b = mask(rgba(other1));
  const ident = iou(a, b);
  const flip = iou(a, flipX(b, e.w, e.h));
  const tag = ident > 0.95 ? 'identical' : flip > 0.95 ? 'mirrored-X' : 'different';
  if (tag === 'identical') same++;
  else if (tag === 'mirrored-X') mirrored++;
  else other++;
  if (rows.length < 10)
    rows.push(`${e.name} vs ${other1.name}: IoU(same)=${ident.toFixed(3)} IoU(flipX)=${flip.toFixed(3)} -> ${tag}`);
}
for (const r of rows) console.log(r);
console.log(`identical=${same} mirroredX=${mirrored} different=${other}`);
