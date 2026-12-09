// Resolve the pixels-per-rig-unit constant empirically: compare the height of the
// character in rig units (bind pose skeleton) with the height of the game's own baked
// frame for the same animation (tightly cropped, so its pixel height is the character).
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { computeSkeleton, transformToPose } from '../packages/core/src/rig';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';

const dir = 'Ari-character_ref';
const doc = JSON.parse(readFileSync(`${dir}/character.txt`, 'utf8'));
const rig = doc.animationRigs[0];
const idx = toTopLeftOrigin(
  await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`))),
  [4096, 4096, 4096, 4096],
);
const pngs = new Map<number, PNG>();

function entryHeight(name: string): number | null {
  const e = idx.byName.get(name);
  if (!e) return null;
  let png = pngs.get(e.atlasIndex);
  if (!png) {
    png = PNG.sync.read(readFileSync(`${dir}/atlas${e.atlasIndex}.png`));
    pngs.set(e.atlasIndex, png);
  }
  let minY = 1e9;
  let maxY = -1e9;
  for (let y = 0; y < e.h; y++)
    for (let x = 0; x < e.w; x++)
      if (png.data[((e.y + y) * png.width + (e.x + x)) * 4 + 3]! > 8) {
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
  return maxY >= minY ? maxY - minY + 1 : null;
}

for (const parentTip of [false, true]) {
  const skel = computeSkeleton(rig, rig.bindTransformList.map(transformToPose), { parentTip });
  const ys = [...skel.values()].map((b) => b.world.y);
  const height = Math.max(...ys) - Math.min(...ys);
  console.log(`bind skeleton parentTip=${parentTip}: y ${Math.min(...ys).toFixed(3)}..${Math.max(...ys).toFixed(3)} height=${height.toFixed(3)} rig units`);
}

// Baked frame heights for Idle, and the plain/scaledUp layer art heights for comparison.
const anims = doc.animations;
const idle = anims[0];
const heights: number[] = [];
for (let i = 0; i < Math.min(idle.numFrames, 40); i++) {
  const v = idle.bakedSpriteKeyframesDict_values[i];
  if (!v) continue;
  const h = entryHeight(v.uniqueId);
  if (h) heights.push(h);
}
heights.sort((a, b) => a - b);
console.log(`\nIdle baked frame heights over ${heights.length} frames: min=${heights[0]} median=${heights[Math.floor(heights.length / 2)]} max=${heights[heights.length - 1]} px`);

// Character silhouette inside the 256 layer canvas: union of all layer albedo bboxes.
let top = 1e9;
let bottom = -1e9;
for (const layer of rig.animationRigLayers) {
  const e = idx.byName.get(`Layer${layer.uniqueId.replace(/^Layer/, '')}_0_0`);
  if (!e) continue;
  let png = pngs.get(e.atlasIndex);
  if (!png) {
    png = PNG.sync.read(readFileSync(`${dir}/atlas${e.atlasIndex}.png`));
    pngs.set(e.atlasIndex, png);
  }
  for (let y = 0; y < e.h; y++)
    for (let x = 0; x < e.w; x++)
      if (png.data[((e.y + y) * png.width + (e.x + x)) * 4 + 3]! > 8) {
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
}
console.log(`layer albedo silhouette rows in the 256 canvas: ${top}..${bottom} = ${bottom - top + 1} px of 256`);

const med = heights[Math.floor(heights.length / 2)]!;
for (const parentTip of [false, true]) {
  const skel = computeSkeleton(rig, rig.bindTransformList.map(transformToPose), { parentTip });
  const ys = [...skel.values()].map((b) => b.world.y);
  const h = Math.max(...ys) - Math.min(...ys);
  console.log(`px/unit from baked median ${med}px / ${h.toFixed(3)}u = ${(med / h).toFixed(2)} (parentTip=${parentTip})`);
  console.log(`px/unit from albedo silhouette ${bottom - top + 1}px / ${h.toFixed(3)}u = ${((bottom - top + 1) / h).toFixed(2)} (parentTip=${parentTip})`);
}
