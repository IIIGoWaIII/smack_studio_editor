import { readFileSync } from 'node:fs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';
import { buildFrameDraw } from '../packages/core/src/scene';
import { computeSkeleton, transformToPose } from '../packages/core/src/rig';

const dir = 'Ari-character_ref';
const doc = JSON.parse(readFileSync(`${dir}/character.txt`, 'utf8'));
const idx = toTopLeftOrigin(
  await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`))),
  [4096, 4096, 4096, 4096],
);
const rig = doc.animationRigs[0];
const anim = doc.animations.find((a: any) => a.name === 'Idle') ?? doc.animations[0];

// Same measure as the app: read the real alpha bbox from the atlas PNG would need pngjs;
// here we use the same bbox the pivot test verified (cell-local), via the atlas.
import { PNG } from 'pngjs';
const png = PNG.sync.read(readFileSync(`${dir}/atlas0.png`));
const measure = (atlasIndex: number, rect: { x: number; y: number; w: number; h: number }) => {
  if (atlasIndex !== 0) return null;
  let x0 = rect.w, y0 = rect.h, x1 = -1, y1 = -1;
  for (let y = 0; y < rect.h; y++)
    for (let x = 0; x < rect.w; x++)
      if (png.data[((rect.y + y) * png.width + (rect.x + x)) * 4 + 3]! > 8) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
  return x1 < x0 ? null : { x0, y0, x1, y1 };
};

const draw = buildFrameDraw(doc, idx, anim, 0, {
  canvasSize: 26, side: 0, kind: 'albedo', restPose: true, tween: true, parentTip: false,
  canvasCenterX: 0, canvasCenterY: 0, extraRotationDeg: 0, depthScale: 1, measure,
})!;
const bind = computeSkeleton(rig, rig.bindTransformList.map(transformToPose), { parentTip: false });

let worst = 0;
for (const s of draw.sprites) {
  const layer = rig.animationRigLayers.find((l) => l.uniqueId === s.layerId)!;
  const cfg = layer.configurationList[s.configIndex];
  const bone = bind.get(cfg.boneIndices[0]);
  if (!bone) continue;
  const lx = (s.pivotX - s.texture.w / 2) * (26 / 256);
  const ly = (s.texture.h / 2 - s.pivotY) * (26 / 256);
  const angle = 2 * Math.atan2(s.quat.z, s.quat.w);
  const rx = lx * Math.cos(angle) - ly * Math.sin(angle);
  const ry = lx * Math.sin(angle) + ly * Math.cos(angle);
  const px = s.centerX + rx;
  const py = s.centerY + ry;
  const err = Math.hypot(px - bone.world.x, py - bone.world.y);
  worst = Math.max(worst, err);
  console.log(s.layerId.padEnd(10), 'pivotWorld', px.toFixed(2), py.toFixed(2), 'bone', bone.world.x.toFixed(2), bone.world.y.toFixed(2), 'err', err.toFixed(3));
}
console.log('worst pivot placement error (units):', worst.toFixed(3));
