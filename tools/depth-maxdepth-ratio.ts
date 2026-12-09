// Does maxDepth scale with the layer's canvas extent? Compare each config's maxDepthFront
// with the bounding box of its scaledUp sprite.
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';

const dir = process.argv[2] ?? 'Ari-character_ref';
const idx = toTopLeftOrigin(
  await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`))),
  [4096, 4096, 4096, 4096],
);
const doc = JSON.parse(readFileSync(`${dir}/character.txt`, 'utf8'));
const pngs = new Map<number, PNG>();
const atlas = (n: number) => {
  let p = pngs.get(n);
  if (!p) { p = PNG.sync.read(readFileSync(`${dir}/atlas${n}.png`)); pngs.set(n, p); }
  return p;
};
const byId = new Map<string, any>();
for (const rig of doc.animationRigs)
  for (const l of rig.animationRigLayers)
    l.configurationList.forEach((c: any, ci: number) => byId.set(`${l.uniqueId}_${ci}`, { layer: l.name, ...c }));
const rows: Array<{ base: string; layer: string; bbox: [number, number]; maxF: number; ratio: number }> = [];
for (const [base, cfg] of byId) {
  const m = idx.byName.get(`${base}_scaledUp_0`);
  if (!m) continue;
  const p = atlas(m.atlasIndex);
  let x0 = 999, x1 = -1, y0 = 999, y1 = -1;
  for (let y = 0; y < m.h; y++)
    for (let x = 0; x < m.w; x++) {
      const px = ((m.y + y) * p.width + m.x + x) * 4;
      if (p.data[px + 3]! > 8) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    }
  const w = x1 - x0, h = y1 - y0;
  rows.push({ base, layer: cfg.layer, bbox: [w, h], maxF: cfg.maxDepthFront, ratio: cfg.maxDepthFront / Math.max(w, h) });
}
for (const r of rows.sort((a, b) => b.ratio - a.ratio))
  console.log(r.base.padEnd(10), r.layer.padEnd(7), 'bbox', String(r.bbox).padEnd(9), 'maxF', r.maxF.toFixed(2).padStart(6), 'maxF/maxExtent', r.ratio.toFixed(3));
const rs = rows.map((r) => r.ratio);
console.log('ratio min', Math.min(...rs).toFixed(3), 'max', Math.max(...rs).toFixed(3), 'mean', (rs.reduce((a, b) => a + b, 0) / rs.length).toFixed(3));
