// Check cell alignment: bounding boxes of albedo alpha vs depth non-zero vs scaledUp,
// for one layer, plus a fixed layer<->atlas id mapping check.
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary } from '../packages/core/src/textureIndex';

const dir = process.argv[2] ?? 'Ari-character_ref';
const name = process.argv[3] ?? 'Layer4_0';
const idx = await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`)));
const atlases = new Map<number, PNG>();
function atlas(i: number) {
  let p = atlases.get(i);
  if (!p) { p = PNG.sync.read(readFileSync(`${dir}/atlas${i}.png`)); atlases.set(i, p); }
  return p;
}
function bbox(n: string, use: 'alpha' | 'nonzero') {
  const e = idx.byName.get(n);
  if (!e) return `${n}: missing`;
  const p = atlas(e.atlasIndex);
  let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, count = 0;
  for (let y = 0; y < e.h; y++)
    for (let x = 0; x < e.w; x++) {
      const px = ((e.y + y) * p.width + e.x + x) * 4;
      const v = use === 'alpha' ? p.data[px + 3]! > 8 : p.data[px]! > 0;
      if (v) { count++; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    }
  return `${n} cell=[${e.x},${e.y},${e.w},${e.h}] bbox=[${x0},${y0}..${x1},${y1}] count=${count}`;
}
for (const suffix of ['_0', '_1', '_scaledUp_0', '_depth_0', '_depth_1', '_boneWeight_0']) {
  console.log(bbox(`${name}${suffix}`, suffix.includes('depth') || suffix.includes('boneWeight') ? 'nonzero' : 'alpha'));
}
console.log(bbox(`${name}_depth_0`, 'alpha'));
