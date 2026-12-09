// Per-pixel depth map statistics measured against the *scaledUp* layer canvas (the
// depth map is authored in the same 256x256 canvas space), so silhouette = the
// scaled-up sprite alpha. Prints config maxDepthFront/Back next to the value stats.
// Usage: tsx tools/depth-map-measure.ts [characterDir] [layerIdFilter]
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';

const dir = process.argv[2] ?? 'Ari-character_ref';
const filt = process.argv[3];
const idx = toTopLeftOrigin(
  await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`))),
  [4096, 4096, 4096, 4096],
);
const doc = JSON.parse(readFileSync(`${dir}/character.txt`, 'utf8'));

const cfgById = new Map<string, any>();
for (const rig of doc.animationRigs)
  for (const layer of rig.animationRigLayers) {
    const id = layer.uniqueId;
    layer.configurationList.forEach((c: any, ci: number) =>
      cfgById.set(`${id}_${ci}`, { layer: layer.name, id, ...c, ci }),
    );
  }
if (!process.env.QUIET) console.error('config keys:', [...cfgById.keys()].join(' '));

const atlases = new Map<number, PNG>();
function atlas(i: number) {
  let p = atlases.get(i);
  if (!p) {
    p = PNG.sync.read(readFileSync(`${dir}/atlas${i}.png`));
    atlases.set(i, p);
  }
  return p;
}

const names = [...idx.byName.keys()].filter((n) => /_depth_\d$/.test(n)).sort();
const rows: string[] = [];
for (const n of names) {
  const base = n.replace(/_depth_(\d)$/, '');
  const side = n.slice(-1);
  if (filt && !base.startsWith(filt)) continue;
  const d = idx.byName.get(n)!;
  const mask = idx.byName.get(`${base}_scaledUp_${side}`);
  const png = atlas(d.atlasIndex);
  const mk = mask ? atlas(mask.atlasIndex) : null;
  let inMin = 255, inMax = 0, inSum = 0, inN = 0, outMax = 0, outNonZero = 0;
  let midBand = 0, alphaMin = 255, alphaMax = 0, nonGray = 0;
  const hist = new Array(8).fill(0);
  for (let y = 0; y < d.h; y++)
    for (let x = 0; x < d.w; x++) {
      const px = ((d.y + y) * png.width + d.x + x) * 4;
      const r = png.data[px]!, g = png.data[px + 1]!, b = png.data[px + 2]!, al = png.data[px + 3]!;
      alphaMin = Math.min(alphaMin, al);
      alphaMax = Math.max(alphaMax, al);
      if (r !== g || g !== b) nonGray++;
      let inside = false;
      if (mk) {
        const mp = ((mask!.y + y) * mk.width + mask!.x + x) * 4;
        inside = mk.data[mp + 3]! > 8;
      }
      if (inside) {
        inMin = Math.min(inMin, r);
        inMax = Math.max(inMax, r);
        inSum += r;
        inN++;
        hist[Math.min(7, r >> 5)]!++;
        if (r >= 120 && r <= 136) midBand++;
      } else {
        outMax = Math.max(outMax, r);
        if (r > 0) outNonZero++;
      }
    }
  const cfg = cfgById.get(base);
  rows.push(
    JSON.stringify({
      tex: n,
      layer: cfg?.layer ?? '(orphan)',
      cfg: cfg?.name ?? '-',
      maxF: cfg ? +cfg.maxDepthFront.toFixed(3) : null,
      maxB: cfg ? +cfg.maxDepthBack.toFixed(3) : null,
      sil: inN,
      min: inMin,
      max: inMax,
      mean: +(inSum / (inN || 1)).toFixed(1),
      midBand,
      outsideNonZero: outNonZero,
      outMax,
      alphaMin,
      alphaMax,
      nonGray,
      hist: hist.map((v) => (inN ? Math.round((v / inN) * 100) : 0)),
    }),
  );
}
console.log(rows.join('\n'));
