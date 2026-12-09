// Establishes which albedo framing the depth/boneWeight maps share. Compares the alpha
// bbox of plain vs scaledUp with the non-zero bbox of the depth map, and the IoU between
// the depth support and each albedo's silhouette.
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary, toTopLeftOrigin, textureName } from '../packages/core/src/textureIndex';

const dir = 'Ari-character_ref';
const idx = toTopLeftOrigin(
  await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`))),
  [4096, 4096, 4096, 4096],
);
const png = PNG.sync.read(readFileSync(`${dir}/atlas0.png`));
const doc = JSON.parse(readFileSync(`${dir}/character.txt`, 'utf8'));
const rig = doc.animationRigs[0];

function mask(e: any, test: (r: number, g: number, b: number, a: number) => boolean) {
  const m = new Uint8Array(e.w * e.h);
  let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9, n = 0;
  for (let y = 0; y < e.h; y++)
    for (let x = 0; x < e.w; x++) {
      const p = ((e.y + y) * png.width + (e.x + x)) * 4;
      const r = png.data[p]!, g = png.data[p + 1]!, b = png.data[p + 2]!, a = png.data[p + 3]!;
      if (!test(r, g, b, a)) continue;
      m[y * e.w + x] = 1;
      n++;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  return { m, n, minX, minY, maxX, maxY };
}
const iou = (a: Uint8Array, b: Uint8Array) => {
  let inter = 0, uni = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] || b[i]) uni++;
    if (a[i] && b[i]) inter++;
  }
  return uni ? inter / uni : 0;
};

for (const layer of rig.animationRigLayers.slice(0, 6)) {
  const id = layer.uniqueId;
  const plain = idx.byName.get(textureName(id, 0, 'albedo', 0));
  const up = idx.byName.get(textureName(id, 0, 'scaledUp', 0));
  const depth = idx.byName.get(textureName(id, 0, 'depth', 0));
  if (!plain || !up || !depth) continue;
  const mp = mask(plain, (_r, _g, _b, a) => a > 8);
  const mu = mask(up, (_r, _g, _b, a) => a > 8);
  const md = mask(depth, (r) => r > 0);
  console.log(
    `${id.padEnd(8)} plain n=${mp.n} up n=${mu.n} depth n=${md.n}  IoU(depth,plain)=${iou(md.m, mp.m).toFixed(3)} IoU(depth,up)=${iou(md.m, mu.m).toFixed(3)}`,
  );
}
