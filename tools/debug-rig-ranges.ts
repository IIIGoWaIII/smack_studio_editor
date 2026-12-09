import { readFileSync } from 'node:fs';
const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
for (const name of ['Spry', 'Katsuro', 'Ari']) {
  const doc = JSON.parse(readFileSync(`${root}/${name}/character.txt`, 'utf8'));
  const rig = doc.animationRigs[0];
  const xs = rig.bindTransformList.map((t: any) => t.x);
  const ys = rig.bindTransformList.map((t: any) => t.y);
  const qn = rig.bindTransformList.map((t: any) => Math.hypot(t.rotationQuat.x, t.rotationQuat.y, t.rotationQuat.z, t.rotationQuat.w));
  const lens = rig.bones.map((b: any) => b.length);
  console.log(name, 'scale', doc.scale, 'bind x', Math.min(...xs).toFixed(2), Math.max(...xs).toFixed(2), 'y', Math.min(...ys).toFixed(2), Math.max(...ys).toFixed(2), 'quatNorm', Math.min(...qn).toFixed(3), Math.max(...qn).toFixed(3), 'len', Math.min(...lens).toFixed(2), Math.max(...lens).toFixed(2));
  console.log('   bone idx', rig.bones.map((b: any) => b.boneIndex).join(','));
  console.log('   parents', rig.bindTransformList.map((t: any) => t.parentBoneIndex).join(','));
}
