// Which albedo entry does the pivot contract refer to: the plain `_0` cell or the
// `_scaledUp_0` cell? Fit both and compare. This decides what the renderer must sample.
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary, toTopLeftOrigin, textureName } from '../packages/core/src/textureIndex';
import { toRenderQuat, inPlaneDegrees } from '../packages/core/src/rig';

const dir = 'Ari-character_ref';
const doc = JSON.parse(readFileSync(`${dir}/character.txt`, 'utf8'));
const rig = doc.animationRigs[0];
const idx = toTopLeftOrigin(
  await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`))),
  [4096, 4096, 4096, 4096],
);
const png = PNG.sync.read(readFileSync(`${dir}/atlas0.png`));

function chain() {
  const byIndex = new Map(rig.bones.map((b: any) => [b.boneIndex, b]));
  const out = new Map<number, { x: number; y: number; deg: number }>();
  for (const t of rig.bindTransformList) {
    const p = out.get(t.parentBoneIndex) ?? { x: 0, y: 0, deg: 0 };
    const rad = (p.deg * Math.PI) / 180;
    out.set(t.boneIndex, {
      x: p.x + Math.cos(rad) * t.x - Math.sin(rad) * t.y,
      y: p.y + Math.sin(rad) * t.x + Math.cos(rad) * t.y,
      deg: p.deg + inPlaneDegrees(toRenderQuat(t.rotationQuat)),
    });
  }
  return out;
}

function bbox(e: any) {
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

const world = chain();
for (const kind of ['albedo', 'scaledUp'] as const) {
  const pairs: Array<{ wx: number; wy: number; px: number; py: number }> = [];
  for (const layer of rig.animationRigLayers) {
    const cfg = layer.configurationList[0]!;
    const bone = world.get(cfg.boneIndices[0]);
    const e = idx.byName.get(textureName(layer.uniqueId, 0, kind, 0));
    if (!bone || !e) continue;
    const b = bbox(e);
    pairs.push({
      wx: bone.x,
      wy: bone.y,
      px: b.minX + cfg.boneCenterOfRotationFractionXs[0] * b.w,
      py: b.minY + (1 - cfg.boneCenterOfRotationFractionYs[0]) * b.h,
    });
  }
  let num = 0, den = 0;
  for (const p of pairs) {
    num += p.wx * (p.px - 128) + -p.wy * (p.py - 128);
    den += p.wx * p.wx + p.wy * p.wy;
  }
  const S = num / den;
  const errs = pairs.map((p) => Math.hypot(128 + S * p.wx - p.px, 128 - S * p.wy - p.py));
  const mean = errs.reduce((a, b) => a + b, 0) / errs.length;
  console.log(`${kind.padEnd(10)} n=${pairs.length} bestS=${S.toFixed(4)} meanErr=${mean.toFixed(2)}px worst=${Math.max(...errs).toFixed(2)}px`);
}
