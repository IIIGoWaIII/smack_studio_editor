// Where does our stilt art actually land? Render Walk@99 stilt-only; dump stilt cell bboxes.
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';
import { computeSkeleton, transformToPose } from '../packages/core/src/rig';

const dir = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters/Katsuro';
const doc = JSON.parse(fs.readFileSync(`${dir}/character.txt`, 'utf8')) as any;
const idx = toTopLeftOrigin(await parseTextureIndexBinary(new Uint8Array(fs.readFileSync(`${dir}/texturesDataBinary.txt`))), [4096, 4096]);
const atlas = (p: number) => PNG.sync.read(fs.readFileSync(path.join(dir, `atlas${p}.png`)));

function cellBBox(name: string) {
  const e = idx.byName.get(name);
  if (!e) return `${name}: NOT FOUND`;
  const png = atlas(e.atlasIndex);
  let x0 = 256, y0 = 256, x1 = -1, y1 = -1;
  for (let y = 0; y < e.h; y++)
    for (let x = 0; x < e.w; x++)
      if (png.data[((e.y + y) * png.width + (e.x + x)) * 4 + 3]! > 8) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
  return `${name}: rect ${e.w}x${e.h} art bbox=(${x0},${y0})..(${x1},${y1}) ${x1 < x0 ? 'EMPTY' : `${x1 - x0 + 1}x${y1 - y0 + 1}`}`;
}
for (const n of ['Layer25_0_0', 'Layer25_1_0', 'Layer26_0_0', 'Layer26_1_0']) console.log(cellBBox(n));

// bind rotation of the stilt bones
const rig = doc.animationRigs[0];
for (const t of rig.bindTransformList) {
  const b = rig.bones.find((x: any) => x.boneIndex === t.boneIndex);
  if (!/stilt/i.test(b?.name ?? '')) continue;
  console.log(`${b.name} bind: x=${t.x} y=${t.y} z=${t.z} quat=${JSON.stringify(t.rotationQuat)}`);
}
// posed stilt transforms at the keyframe
const walk = doc.animations.find((a: any) => a.name === 'Walk');
const keys: number[] = walk.animationRigKeyframesDict_keys;
const tids: number[] = walk.animationRigKeyframesDict_timelineIds;
const values: any[] = walk.animationRigKeyframesDict_values;
let i99 = -1;
for (let i = 0; i < keys.length; i++) if (keys[i] === 99 && tids[i] === 0) i99 = i;
const c = values[i99].contentList[0];
for (const bt of c.boneTransformList) {
  const b = rig.bones.find((x: any) => x.boneIndex === bt.boneIndex);
  if (!/stilt|root|leg/i.test(b?.name ?? '')) continue;
  console.log(`posed ${b.name}: x=${bt.x} y=${bt.y} z=${bt.z} quat=${JSON.stringify(bt.rotationQuat)} scaleX=${bt.scaleX} scaleY=${bt.scaleY} depthOffset=${bt.depthOffset}`);
}
// compute bind + posed world quats and the in-plane delta the renderer uses
import { inPlaneDegrees, conjQuat, mulQuat, normalizeQuat, toRenderQuat, DEG } from '../packages/core/src/rig';
const bindSkel = computeSkeleton(rig, rig.bindTransformList.map(transformToPose), { parentTip: false });
const posedSkel = computeSkeleton(rig, c.boneTransformList.map(transformToPose), { parentTip: false });
for (const nm of ['StiltL', 'StiltR']) {
  const b = rig.bones.find((x: any) => x.name === nm);
  const bind = bindSkel.get(b.boneIndex)!;
  const posed = posedSkel.get(b.boneIndex)!;
  const delta = normalizeQuat(mulQuat(posed.worldQuat, conjQuat(bind.worldQuat)));
  console.log(`${nm}: bind world=(${bind.world.x.toFixed(2)},${bind.world.y.toFixed(2)}) inPlaneBind=${inPlaneDegrees(bind.worldQuat).toFixed(1)}`);
  console.log(`${nm}: posed world=(${posed.world.x.toFixed(2)},${posed.world.y.toFixed(2)}) inPlanePosed=${inPlaneDegrees(posed.worldQuat).toFixed(1)} deltaInPlane=${inPlaneDegrees(delta).toFixed(1)}`);
}
