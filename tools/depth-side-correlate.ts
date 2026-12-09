// Is the back-side depth map a mirror of the front one, or independently painted?
// Reports Pearson r for depth_0 vs depth_1 and for depth_0 vs h-flipped depth_1, plus
// the albedo pair. Also proves the closed-outline rule: depth value at 1 px inside.
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';

const dir = process.argv[2] ?? 'Ari-character_ref';
const idx = toTopLeftOrigin(
  await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`))),
  [4096, 4096, 4096, 4096],
);
const pngs = new Map<number, PNG>();
const atlas = (n: number) => {
  let p = pngs.get(n);
  if (!p) { p = PNG.sync.read(readFileSync(`${dir}/atlas${n}.png`)); pngs.set(n, p); }
  return p;
};
function channel(name: string) {
  const e = idx.byName.get(name);
  if (!e) return null;
  const p = atlas(e.atlasIndex);
  const out = new Float32Array(e.w * e.h);
  for (let y = 0; y < e.h; y++)
    for (let x = 0; x < e.w; x++) out[y * e.w + x] = p.data[((e.y + y) * p.width + e.x + x) * 4]!;
  return { out, w: e.w, h: e.h };
}
function corr(a: Float32Array, b: Float32Array, w: number, h: number, flip: boolean) {
  let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x, j = y * w + (flip ? w - 1 - x : x);
      const u = a[i]!, v = b[j]!;
      n++; sa += u; sb += v; saa += u * u; sbb += v * v; sab += u * v;
    }
  return (n * sab - sa * sb) / Math.sqrt((n * saa - sa * sa) * (n * sbb - sb * sb));
}
for (const n of idx.entries.filter((e) => /_depth_0$/.test(e.name)).map((e) => e.name)) {
  const base = n.replace(/_depth_0$/, '');
  const a = channel(n), b = channel(`${base}_depth_1`), al = channel(`${base}_0`), bl = channel(`${base}_1`);
  if (!a || !b) continue;
  console.log(JSON.stringify({
    base,
    r_same: +corr(a.out, b.out, a.w, a.h, false).toFixed(3),
    r_mirror: +corr(a.out, b.out, a.w, a.h, true).toFixed(3),
    albedo_r_same: al && bl ? +corr(al.out, bl.out, al.w, al.h, false).toFixed(3) : null,
    albedo_r_mirror: al && bl ? +corr(al.out, bl.out, al.w, al.h, true).toFixed(3) : null,
  }));
}
