// Fit depth = a * distanceToEdge + b over the 3..10 px band (near-edge ramp), and report
// the interior plateau, to test whether shipped depth maps are procedural puffs.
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
const D = 9999;
function distInside(mask: Uint8Array, w: number, h: number) {
  // distance to the nearest outside pixel; outside pixels start at 0
  const d = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) d[i] = mask[i] ? D : 0;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!mask[i]) continue;
      d[i] = Math.min(d[i]!, d[i - 1]! + 1, d[i - w]! + 1, d[i - w - 1]! + 1.414, d[i - w + 1]! + 1.414);
    }
  for (let y = h - 2; y > 0; y--)
    for (let x = w - 2; x > 0; x--) {
      const i = y * w + x;
      if (!mask[i]) continue;
      d[i] = Math.min(d[i]!, d[i + 1]! + 1, d[i + w]! + 1, d[i + w + 1]! + 1.414, d[i + w - 1]! + 1.414);
    }
  return d;
}
for (const n of idx.entries.filter((e) => /_depth_[01]$/.test(e.name)).map((e) => e.name)) {
  const base = n.replace(/_depth_[01]$/, '');
  const d = idx.byName.get(n)!, m = idx.byName.get(`${base}_scaledUp_0`)!;
  const dp = atlas(d.atlasIndex), mp = atlas(m.atlasIndex);
  const w = d.w, h = d.h;
  const mask = new Uint8Array(w * h), val = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const mi = ((m.y + y) * mp.width + m.x + x) * 4;
      const di = ((d.y + y) * dp.width + d.x + x) * 4;
      mask[y * w + x] = mp.data[mi + 3]! > 8 ? 1 : 0;
      val[y * w + x] = dp.data[di]!;
    }
  const dist = distInside(mask, w, h);
  // per-pixel regression inside the 3..10 px band
  let n2 = 0, sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0;
  const plateau: number[] = [];
  const dSum = new Array(7).fill(0), dN = new Array(7).fill(0);
  for (let i = 0; i < w * h; i++) {
    if (!mask[i] || dist[i]! >= D) continue;
    const dd = dist[i]!;
    const bucket = Math.round(dd);
    if (bucket >= 1 && bucket <= 6) { dSum[bucket] += val[i]!; dN[bucket]!++; }
    if (dd >= 3 && dd <= 10) { n2++; sx += dd; sy += val[i]!; sxx += dd * dd; sxy += dd * val[i]!; syy += val[i]! * val[i]!; }
    if (dd >= 14) plateau.push(val[i]!);
  }
  const a = (n2 * sxy - sx * sy) / (n2 * sxx - sx * sx);
  const b = (sy - a * sx) / n2;
  const r = (n2 * sxy - sx * sy) / Math.sqrt((n2 * sxx - sx * sx) * (n2 * syy - sy * sy));
  plateau.sort((x, y) => x - y);
  const med = plateau.length ? plateau[Math.floor(plateau.length / 2)]! : -1;
  console.log(JSON.stringify({
    tex: n, rampSlope: +a.toFixed(2), rampIntercept: +b.toFixed(1), r: +r.toFixed(3),
    plateauMedian: med, plateauN: plateau.length, meanAtDist1to6: [1,2,3,4,5,6].map((b) => (dN[b] ? +(dSum[b] / dN[b]).toFixed(1) : -1)),
  }));
}
