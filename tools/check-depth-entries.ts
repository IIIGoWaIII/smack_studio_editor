import { readFileSync } from 'node:fs';
import { parseTextureIndexBinary, toTopLeftOrigin, textureName } from '../packages/core/src/textureIndex';
import { buildFrameDraw } from '../packages/core/src/scene';
import { PNG } from 'pngjs';

const dir = 'Ari-character_ref';
const doc = JSON.parse(readFileSync(`${dir}/character.txt`, 'utf8'));
const idx = toTopLeftOrigin(
  await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`))),
  [4096, 4096],
);
const png = PNG.sync.read(readFileSync(`${dir}/atlas0.png`));
const measure = (_a: number, r: { x: number; y: number; w: number; h: number }) => {
  let x0 = r.w, y0 = r.h, x1 = -1, y1 = -1;
  for (let y = 0; y < r.h; y++)
    for (let x = 0; x < r.w; x++)
      if (png.data[((r.y + y) * png.width + (r.x + x)) * 4 + 3]! > 8) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
  return x1 < x0 ? null : { x0, y0, x1, y1 };
};
const anim = doc.animations.find((a: any) => a.name === 'Idle');
const draw = buildFrameDraw(doc, idx, anim, 0, {
  canvasSize: 26, side: 0, kind: 'albedo', restPose: false, tween: true, parentTip: false,
  canvasCenterX: 0, canvasCenterY: 0, extraRotationDeg: 0, depthScale: 1, measure,
})!;
for (const s of draw.sprites) {
  const depth = idx.byName.get(textureName(s.layerId, s.configIndex, 'depth', 0));
  console.log(
    s.layerId.padEnd(10),
    'maxDepth', s.maxDepthFront?.toFixed(2), s.maxDepthBack?.toFixed(2),
    'depthEntry', depth ? `${depth.w}x${depth.h}@${depth.x},${depth.y}` : 'NONE',
  );
}
