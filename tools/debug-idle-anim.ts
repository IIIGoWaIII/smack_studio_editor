import { readFileSync } from 'node:fs';
const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
for (const name of ['Spry', 'Katsuro']) {
  const doc = JSON.parse(readFileSync(`${root}/${name}/character.txt`, 'utf8'));
  const i = doc.animations.findIndex((a: any) => a.name === 'Idle');
  const a = doc.animations[i];
  const v = a.animationRigKeyframesDict_values[0];
  const list = v.contentList[0].boneTransformList;
  const xs = list.map((t: any) => t.x);
  const ys = list.map((t: any) => t.y);
  console.log(name, 'idle idx', i, 'keys', a.animationRigKeyframesDict_keys.slice(0, 5), 'contentLists', v.contentList.length, 'bones', list.length);
  console.log('  x', Math.min(...xs).toFixed(2), Math.max(...xs).toFixed(2), 'y', Math.min(...ys).toFixed(2), Math.max(...ys).toFixed(2));
  console.log('  timelineIds', a.animationRigKeyframesDict_timelineIds.length, 'timelines', a.animationTimelines.map((t: any) => t.timelineId + ':' + t.timelineType).join(','));
  console.log('  rigs', doc.animationRigs.length, 'first rig id', doc.animationRigs[0].uniqueId, 'content rig', v.contentList[0].animationRigUniqueId);
}
