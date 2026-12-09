import { readFileSync } from 'node:fs';
const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
for (const name of ['Spry', 'Katsuro', 'Ari']) {
  const doc = JSON.parse(readFileSync(`${root}/${name}/character.txt`, 'utf8'));
  const rig = doc.animationRigs[0];
  const v = doc.animations[0].animationRigKeyframesDict_values[0];
  const list = v.contentList[0].boneTransformList;
  const xs = list.map((t: any) => t.x);
  const ys = list.map((t: any) => t.y);
  console.log(name, 'frame0 bones', list.length, 'x', Math.min(...xs).toFixed(2), Math.max(...xs).toFixed(2), 'y', Math.min(...ys).toFixed(2), Math.max(...ys).toFixed(2));
  console.log('  rig.bones parents', rig.bones.map((b: any) => b.parentIndex).join(','));
  console.log('  frame boneIdx', list.map((t: any) => t.boneIndex).join(','));
}
