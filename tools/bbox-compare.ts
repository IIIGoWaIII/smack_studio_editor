// Compare alpha bounding boxes of a layer's albedo vs scaledUp canvas.
// Usage: npx tsx tools/bbox-compare.ts <dir> <base e.g. Layer4_0>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { readBinaryIndex } from './textureIndexRaw';

const [dir, base] = process.argv.slice(2) as [string, string];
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
function mask(e: any) {
  const src = atlas(e.atlasIndex);
  const y = src.height - e.y - e.h;
  const m = new Uint8Array(e.w * e.h);
  for (let yy = 0; yy < e.h; yy++)
    for (let xx = 0; xx < e.w; xx++) m[yy * e.w + xx] = src.data[((y + yy) * src.width + e.x + xx) * 4 + 3]!;
  return m;
}
function bbox(m: Uint8Array, w: number, h: number) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1, n = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (m[y * w + x]! > 16) {
        n++;
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
  return { x0, y0, x1, y1, n, w: x1 - x0 + 1, h: y1 - y0 + 1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}
for (const suffix of ['_0', '_scaledUp_0']) {
  const e = entries.find((x) => x.name === `${base}${suffix}`);
  if (!e) continue;
  const r = bbox(mask(e), e.w, e.h);
  console.log(
    `${base}${suffix}: rect a${e.atlasIndex}(${e.x},${e.y}) px=${r.n} bbox=(${r.x0},${r.y0})-(${r.x1},${r.y1}) ${r.w}x${r.h} centre=(${r.cx},${r.cy})`,
  );
}
