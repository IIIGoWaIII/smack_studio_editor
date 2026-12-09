// Channel statistics of boneWeight textures: which channel varies, over what range,
// relative to the sprite silhouette.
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
for (const n of ['Layer4_0_boneWeight_0', 'Layer2_0_boneWeight_0', 'Layer10_0_boneWeight_0']) {
  for (const tex of [n]) {
    const e = idx.byName.get(tex);
    if (!e) { console.log(tex, 'missing'); continue; }
    const p = atlas(e.atlasIndex);
    const base = tex.replace(/_boneWeight_0$/, '');
    const m = idx.byName.get(`${base}_scaledUp_0`)!;
    const mp = atlas(m.atlasIndex);
    let rMin = 255, rMax = 0, gMin = 255, gMax = 0, bMin = 255, bMax = 0, aMin = 255, aMax = 0;
    const bHist = new Map<number, number>();
    let inside = 0, insideB255 = 0;
    for (let y = 0; y < e.h; y++)
      for (let x = 0; x < e.w; x++) {
        const px = ((e.y + y) * p.width + e.x + x) * 4;
        const r = p.data[px]!, g = p.data[px + 1]!, b = p.data[px + 2]!, a = p.data[px + 3]!;
        rMin = Math.min(rMin, r); rMax = Math.max(rMax, r);
        gMin = Math.min(gMin, g); gMax = Math.max(gMax, g);
        bMin = Math.min(bMin, b); bMax = Math.max(bMax, b);
        aMin = Math.min(aMin, a); aMax = Math.max(aMax, a);
        bHist.set(b, (bHist.get(b) ?? 0) + 1);
        const mi = ((m.y + y) * mp.width + m.x + x) * 4;
        if (mp.data[mi + 3]! > 8) { inside++; if (b === 255) insideB255++; }
      }
    console.log(JSON.stringify({
      tex, r: [rMin, rMax], g: [gMin, gMax], b: [bMin, bMax], a: [aMin, aMax],
      bDistinct: bHist.size, topB: [...bHist].sort((x, y) => y[1] - x[1]).slice(0, 5),
      inside, insideB255, insidePct255: +((insideB255 / inside) * 100).toFixed(1),
    }));
  }
}
