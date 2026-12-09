import { readFileSync } from 'node:fs';
import { computeSkeleton, transformToPose } from '../packages/core/src/rig';
const dir = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters/Spry';
const doc = JSON.parse(readFileSync(`${dir}/character.txt`, 'utf8'));
const rig = doc.animationRigs[0];
const list = doc.animations[0].animationRigKeyframesDict_values[0].contentList[0].boneTransformList;
const nums = (f: string) => list.map((t: any) => t[f]);
for (const f of ['x', 'y', 'z', 'scaleX', 'scaleY']) {
  const v = nums(f);
  console.log(f, Math.min(...v).toFixed(2), Math.max(...v).toFixed(2));
}
const qn = list.map((t: any) => Math.hypot(t.rotationQuat.x, t.rotationQuat.y, t.rotationQuat.z, t.rotationQuat.w));
console.log('quatNorm', Math.min(...qn).toFixed(4), Math.max(...qn).toFixed(4));
console.log('depthOffset', Math.min(...nums('depthOffset')).toFixed(1), Math.max(...nums('depthOffset')).toFixed(1));
const skel = computeSkeleton(rig, list.map(transformToPose), { parentTip: false });
for (const [k, w] of skel) console.log(k, w.world.x.toFixed(2), w.world.y.toFixed(2));
