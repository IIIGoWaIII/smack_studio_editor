// Spot-check the rig↔cell binding contract independently: convert each layer's pivot
// fraction into cell coordinates and compare with its bone's bind position under two
// candidate models (parent-tip vs not, and two px-per-unit constants).
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';

const dir = 'Ari-character_ref';
const doc = JSON.parse(readFileSync(`${dir}/character.txt`, 'utf8'));
const rig = doc.animationRigs[0];
const idx = toTopLeftOrigin(
  await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`))),
  [4096, 4096, 4096, 4096],
);
const png = PNG.sync.read(readFileSync(`${dir}/atlas0.png`));

// bind world positions
function bindWorld(parentTip: boolean) {
  const out = new Map<number, { x: number; y: number }>();
  const byIndex = new Map(rig.bones.map((b: any) => [b.boneIndex, b]));
  for (const t of rig.bindTransformList) {
    const parent = out.get(t.parentBoneIndex) ?? { x: 0, y: 0 };
    // rotations in the bind pose are all zero in Ari, so no rotation is applied here
    const tip = parentTip ? (byIndex.get(t.parentBoneIndex)?.length ?? 0) : 0;
    out.set(t.boneIndex, { x: parent.x + t.x + tip, y: parent.y + t.y });
  }
  return out;
}

function bbox(name: string) {
  const e = idx.byName.get(name);
  if (!e) return null;
  let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
  for (let y = 0; y < e.h; y++)
    for (let x = 0; x < e.w; x++)
      if (png.data[((e.y + y) * png.width + (e.x + x)) * 4 + 3]! > 8) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
  return { minX, minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

const models = [
  { tag: 'noTip S=9.8462 (doc 03)', parentTip: false, S: 9.8462 },
  { tag: 'tip   S=9.8462', parentTip: true, S: 9.8462 },
  { tag: 'tip   S=10.42 (mine)', parentTip: true, S: 10.42 },
  { tag: 'noTip S=10.32 (24.8u)', parentTip: false, S: 10.32 },
];

for (const m of models) {
  const world = bindWorld(m.parentTip);
  const errs: number[] = [];
  for (const layer of rig.animationRigLayers) {
    const cfg = layer.configurationList[0]!;
    const boneIndex = cfg.boneIndices[0];
    const w = world.get(boneIndex);
    if (!w) continue;
    const bb = bbox(`${layer.uniqueId}_0_0`);
    if (!bb) continue;
    const fx = cfg.boneCenterOfRotationFractionXs[0];
    const fy = cfg.boneCenterOfRotationFractionYs[0];
    const pCell = { x: bb.minX + fx * bb.w, y: bb.minY + (1 - fy) * bb.h };
    const bCell = { x: 128 + m.S * w.x, y: 128 - m.S * w.y };
    errs.push(Math.hypot(pCell.x - bCell.x, pCell.y - bCell.y));
  }
  errs.sort((a, b) => a - b);
  const mean = errs.reduce((s, e) => s + e, 0) / errs.length;
  console.log(`${m.tag.padEnd(26)} mean=${mean.toFixed(2)} px  median=${errs[Math.floor(errs.length / 2)]!.toFixed(2)}  worst=${errs[errs.length - 1]!.toFixed(2)}  (${errs.length} layers)`);
}
