import { readFileSync } from 'node:fs';
import { computeSkeleton, transformToPose } from '../packages/core/src/rig';
const dir = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters/Spry';
const doc = JSON.parse(readFileSync(`${dir}/character.txt`, 'utf8'));
const rig = doc.animationRigs[0];
const skel = computeSkeleton(rig, rig.bindTransformList.map(transformToPose), { parentTip: false });
for (const b of rig.bones) {
  const w = skel.get(b.boneIndex);
  console.log(String(b.boneIndex).padStart(12), b.name.padEnd(10), 'parent', String(b.parentIndex).padStart(12), 'world', w ? `${w.world.x.toFixed(2)},${w.world.y.toFixed(2)},${w.world.z.toFixed(2)}` : 'MISSING');
}
