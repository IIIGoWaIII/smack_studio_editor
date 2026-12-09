// Faithful re-check of the pivot contract: walk the bind chain with rotations, convert
// to cell space, and compare the layer pivot point with the bone position. Fits the
// px-per-unit constant by least squares so the two models are compared fairly.
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';
import { toRenderQuat, inPlaneDegrees } from '../packages/core/src/rig';

const dir = 'Ari-character_ref';
const doc = JSON.parse(readFileSync(`${dir}/character.txt`, 'utf8'));
const rig = doc.animationRigs[0];
const idx = toTopLeftOrigin(
  await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`))),
  [4096, 4096, 4096, 4096],
);
const png = PNG.sync.read(readFileSync(`${dir}/atlas0.png`));

const byIndex = new Map(rig.bones.map((b: any) => [b.boneIndex, b]));

function chain(parentTip: boolean) {
  const out = new Map<number, { x: number; y: number; deg: number }>();
  for (const t of rig.bindTransformList) {
    const parent = out.get(t.parentBoneIndex) ?? { x: 0, y: 0, deg: 0 };
    const tip = parentTip ? (byIndex.get(t.parentBoneIndex)?.length ?? 0) : 0;
    const lx = t.x + tip;
    const ly = t.y;
    const rad = (parent.deg * Math.PI) / 180;
    const wx = parent.x + Math.cos(rad) * lx - Math.sin(rad) * ly;
    const wy = parent.y + Math.sin(rad) * lx + Math.cos(rad) * ly;
    out.set(t.boneIndex, { x: wx, y: wy, deg: parent.deg + inPlaneDegrees(toRenderQuat(t.rotationQuat)) });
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

for (const parentTip of [false, true]) {
  const world = chain(parentTip);
  const pairs: Array<{ wx: number; wy: number; px: number; py: number }> = [];
  for (const layer of rig.animationRigLayers) {
    const cfg = layer.configurationList[0]!;
    const boneIndex = cfg.boneIndices[0];
    const w = world.get(boneIndex);
    if (!w) continue;
    const bb = bbox(`${layer.uniqueId}_0_0`);
    if (!bb) continue;
    const fx = cfg.boneCenterOfRotationFractionXs[0];
    const fy = cfg.boneCenterOfRotationFractionYs[0];
    pairs.push({ wx: w.x, wy: w.y, px: bb.minX + fx * bb.w, py: bb.minY + (1 - fy) * bb.h });
  }
  // least-squares S with fixed centre (128,128) and fixed signs
  let num = 0;
  let den = 0;
  for (const p of pairs) {
    const bx = p.wx;
    const by = -p.wy;
    const dx = p.px - 128;
    const dy = p.py - 128;
    num += bx * dx + by * dy;
    den += bx * bx + by * by;
  }
  const S = num / den;
  const errs = pairs.map((p) => Math.hypot(128 + S * p.wx - p.px, 128 - S * p.wy - p.py));
  errs.sort((a, b) => a - b);
  const mean = errs.reduce((s, e) => s + e, 0) / errs.length;
  console.log(`parentTip=${String(parentTip).padEnd(5)} bestS=${S.toFixed(4)} mean=${mean.toFixed(2)}px median=${errs[Math.floor(errs.length / 2)]!.toFixed(2)} worst=${errs[errs.length - 1]!.toFixed(2)} units/canvas=${(256 / S).toFixed(2)}`);
  for (let i = 0; i < pairs.length; i++) {
    const p = pairs[i]!;
    console.log(`   pivot(${p.px.toFixed(1)},${p.py.toFixed(1)}) bone(${(128 + S * p.wx).toFixed(1)},${(128 - S * p.wy).toFixed(1)}) err=${errs[i]!.toFixed(1)}`);
  }
}
