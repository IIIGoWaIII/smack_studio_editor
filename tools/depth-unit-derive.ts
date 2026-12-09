// Derive the canvas-pixel-per-rig-unit factor: compare bind-pose bone positions with
// the alpha centroid of each layer's scaledUp canvas. Settles whether maxDepth and
// depthOffset are in canvas pixels or rig units.
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';

const dir = process.argv[2] ?? 'Ari-character_ref';
const idx = toTopLeftOrigin(
  await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`))),
  [4096, 4096, 4096, 4096],
);
const doc = JSON.parse(readFileSync(`${dir}/character.txt`, 'utf8'));
const rig = doc.animationRigs[0];
const pngs = new Map<number, PNG>();
const atlas = (n: number) => {
  let p = pngs.get(n);
  if (!p) { p = PNG.sync.read(readFileSync(`${dir}/atlas${n}.png`)); pngs.set(n, p); }
  return p;
};
function centroid(name: string) {
  const e = idx.byName.get(name);
  if (!e) return null;
  const p = atlas(e.atlasIndex);
  let sx = 0, sy = 0, n = 0;
  for (let y = 0; y < e.h; y++)
    for (let x = 0; x < e.w; x++) {
      const px = ((e.y + y) * p.width + e.x + x) * 4;
      if (p.data[px + 3]! > 8) { sx += x; sy += y; n++; }
    }
  return { cx: sx / n, cy: sy / n, n };
}
console.log('bindTransformList[0..2]:');
for (const bt of rig.bindTransformList.slice(0, 3))
  console.log(' bone', bt.boneIndex, 'x', bt.x.toFixed(4), 'y', bt.y.toFixed(4), 'z', bt.z, 'rotQuat', JSON.stringify(bt.rotationQuat));
console.log('previewTransformList[0..2]:');
for (const bt of (rig.previewTransformList ?? []).slice(0, 3))
  console.log(' bone', bt.boneIndex, 'x', bt.x.toFixed(4), 'y', bt.y.toFixed(4), 'z', bt.z);
const layers = rig.animationRigLayers;
for (const l of layers) {
  const c = centroid(`${l.uniqueId}_0_scaledUp_0`);
  const b = rig.bindTransformList.find((x: any) => x.boneIndex === (l.configurationList[0].boneIndices?.[0] ?? -1));
  console.log(
    l.uniqueId, l.name.padEnd(6),
    'canvas centroid', c ? `${c.cx.toFixed(1)},${c.cy.toFixed(1)} n=${c.n}` : '-',
    '| bone', b?.boneIndex, b ? `${b.x.toFixed(3)},${b.y.toFixed(3)}` : '-',
    '| cfg maxDepth', l.configurationList[0].maxDepthFront.toFixed(2),
  );
}
