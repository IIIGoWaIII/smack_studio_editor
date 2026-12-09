// Is the shipped depth map procedural? Test depth value against distance-to-silhouette-edge.
// Implements a 2-pass chamfer distance transform over the scaledUp alpha mask and prints
// mean depth per distance bin plus a linear fit (slope = depth units per edge pixel).
// Usage: tsx tools/depth-edge-slope.ts [charDir] [LayerX_Y ...]
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';

const dir = process.argv[2] ?? 'Ari-character_ref';
const only = process.argv.slice(3);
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
const D = 9999;
function distanceInside(mask: Uint8Array, w: number, h: number) {
  const d = new Float32Array(w * h).fill(D);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (mask[y * w + x]) d[y * w + x] = x === 0 || y === 0 || x === w - 1 || y === h - 1 ? 1 : D;
  // chamfer, forward
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!mask[i]) continue;
      d[i] = Math.min(d[i], d[i - 1]! + 1, d[i - w]! + 1, d[i - w - 1]! + 1.414, d[i - w + 1]! + 1.414);
    }
  for (let y = h - 2; y > 0; y--)
    for (let x = w - 2; x > 0; x--) {
      const i = y * w + x;
      if (!mask[i]) continue;
      d[i] = Math.min(d[i], d[i + 1]! + 1, d[i + w]! + 1, d[i + w + 1]! + 1.414, d[i + w - 1]! + 1.414);
    }
  return d;
}

const names = idx.entries.filter((e) => /_depth_0$/.test(e.name)).map((e) => e.name);
for (const n of names) {
  const base = n.replace(/_depth_0$/, '');
  if (only.length && !only.some((o) => base.startsWith(o))) continue;
  const d = idx.byName.get(n)!;
  const m = idx.byName.get(`${base}_scaledUp_0`)!;
  const dp = atlas(d.atlasIndex), mp = atlas(m.atlasIndex);
  const w = d.w, h = d.h;
  const mask = new Uint8Array(w * h);
  const val = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const mi = ((m.y + y) * mp.width + m.x + x) * 4;
      const di = ((d.y + y) * dp.width + d.x + x) * 4;
      mask[y * w + x] = mp.data[mi + 3]! > 8 ? 1 : 0;
      val[y * w + x] = dp.data[di]!;
    }
  const dist = distanceInside(mask, w, h);
  const bins: Array<{ n: number; s: number; s2: number; mn: number; mx: number }> = [];
  for (let i = 0; i < w * h; i++) {
    if (!mask[i] || dist[i]! >= D) continue;
    const b = Math.min(29, Math.floor(dist[i]!));
    const e = (bins[b] ??= { n: 0, s: 0, s2: 0, mn: 255, mx: 0 });
    e.n++; e.s += val[i]!; e.s2 += val[i]! * val[i]!; e.mn = Math.min(e.mn, val[i]!); e.mx = Math.max(e.mx, val[i]!);
  }
  let sn = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let b = 0; b < 12; b++) {
    const e = bins[b];
    if (!e || e.n < 20) continue;
    sn += e.n; sx += e.n * b; sy += e.s; sxx += e.n * b * b; sxy += e.n * b * e.s;
  }
  const slope = (sn * sxy - sx * sy) / (sn * sxx - sx * sx);
  const intercept = (sy - slope * sx) / sn;
  const meanAt = (b: number) => (bins[b] && bins[b].n ? +(bins[b]!.s / bins[b]!.n).toFixed(0) : -1);
  const sd = (b: number) => {
    const e = bins[b];
    if (!e || e.n < 20) return -1;
    const mu = e.s / e.n;
    return +Math.sqrt(Math.max(0, e.s2 / e.n - mu * mu)).toFixed(1);
  };
  console.log(JSON.stringify({
    tex: n, slopePerPx: +slope.toFixed(2), intercept: +intercept.toFixed(1),
    meanByDist: [0, 1, 2, 3, 5, 8, 12, 16, 22].map(meanAt),
    sdByDist: [0, 1, 2, 3, 5, 8, 12, 16, 22].map(sd),
    maxDist: +bins.reduce((mx, e, i) => (e && e.n > 5 ? i : mx), 0).toFixed(0),
  }));
}
