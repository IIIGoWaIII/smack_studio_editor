// Reads the shipped atlas index, crops every layer depth / albedo / boneWeight texture
// and reports pixel statistics. This is how the depth encoding is established from the
// shipped art rather than guessed: a depth map is a grayscale image, so its value range
// and the value it holds outside the sprite silhouette tell us what 0 means.
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';

const dir = process.argv[2] ?? 'Ari-character_ref';
const index = toTopLeftOrigin(
  await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`))),
  [4096, 4096, 4096, 4096],
);

const atlases = new Map<number, PNG>();
function atlas(i: number): PNG {
  let p = atlases.get(i);
  if (!p) {
    p = PNG.sync.read(readFileSync(`${dir}/atlas${i}.png`));
    atlases.set(i, p);
  }
  return p;
}

interface Stats {
  min: number;
  max: number;
  mean: number;
  unique: number;
  outsideValue: number | null;
  coverage: number;
}

function sample(e: { atlasIndex: number; x: number; y: number; w: number; h: number }, alphaMask?: Uint8Array): Stats {
  const png = atlas(e.atlasIndex);
  let min = 255;
  let max = 0;
  let sum = 0;
  let n = 0;
  const seen = new Set<number>();
  for (let yy = 0; yy < e.h; yy++) {
    for (let xx = 0; xx < e.w; xx++) {
      const maskAt = alphaMask ? yy * e.w + xx : -1;
      if (alphaMask && maskAt >= 0 && !alphaMask[maskAt]) continue;
      const px = ((e.y + yy) * png.width + (e.x + xx)) * 4;
      const r = png.data[px]!;
      const g = png.data[px + 1]!;
      const b = png.data[px + 2]!;
      if (r !== g || g !== b) continue;
      min = Math.min(min, r);
      max = Math.max(max, r);
      sum += r;
      n++;
      if (seen.size < 4096) seen.add(r);
    }
  }
  return { min, max, mean: n ? sum / n : 0, unique: seen.size, outsideValue: null, coverage: n / (e.w * e.h) };
}

const rows: string[] = [];
const names = [...index.byName.keys()].filter((n) => n.startsWith('Layer'));
const layers = [...new Set(names.map((n) => n.replace(/_(depth|boneWeight|scaledUp)?_\d$/, '')))].sort();

for (const base of layers) {
  const albedo = index.byName.get(`${base}_0`);
  const depth = index.byName.get(`${base}_depth_0`);
  const weight = index.byName.get(`${base}_boneWeight_0`);
  if (!albedo) continue;
  const png = atlas(albedo.atlasIndex);
  const mask = new Uint8Array(albedo.w * albedo.h);
  for (let yy = 0; yy < albedo.h; yy++) {
    for (let xx = 0; xx < albedo.w; xx++) {
      const px = ((albedo.y + yy) * png.width + (albedo.x + xx)) * 4;
      mask[yy * albedo.w + xx] = png.data[px + 3]! > 8 ? 1 : 0;
    }
  }
  const a = albedo; // albedo includes RGBA so the grayscale filter is skipped for it
  const d = depth ? sample(depth, mask) : null;
  const w = weight ? sample(weight, mask) : null;
  rows.push(
    JSON.stringify({
      layer: base,
      albedo: { atlas: a.atlasIndex, x: a.x, y: a.y, w: a.w, h: a.h },
      depth: depth ? { rect: [depth.x, depth.y, depth.w, depth.h], ...d } : null,
      boneWeight: weight ? { rect: [weight.x, weight.y, weight.w, weight.h], ...w } : null,
    }),
  );
}

console.log(rows.join('\n'));
