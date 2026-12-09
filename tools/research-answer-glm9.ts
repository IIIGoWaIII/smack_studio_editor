// Diagnose skeleton resolution: Eben & Flo bone chains at Side strong@10, Katsuro stilt bones
// and stilt configs, plus per-bone world positions vs bind.
import { readFileSync } from 'node:fs';
import { computeSkeleton, transformToPose } from '../packages/core/src/rig';

const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';

function poseAt(doc: any, animName: string, frame: number) {
  const a = doc.animations.find((x: any) => x.name === animName);
  const keys: number[] = a.animationRigKeyframesDict_keys;
  const values: any[] = a.animationRigKeyframesDict_values;
  let prevI = 0;
  for (let i = 0; i < keys.length; i++) if (keys[i] <= frame) prevI = i;
  return values[prevI].contentList[0];
}

// --- Eben & Flo ---
const ef = JSON.parse(readFileSync(`${root}/Eben & Flo/character.txt`, 'utf8')) as any;
const efRig = ef.animationRigs[0];
console.log('Eben&Flo bones (name, boneIndex, parentIndex, bind x/y):');
const idxToName = new Map(efRig.bones.map((b: any) => [b.boneIndex, b]));
for (const b of efRig.bones) {
  const bind = efRig.bindTransformList.find((t: any) => t.boneIndex === b.boneIndex);
  const parent = idxToName.get(b.parentIndex);
  console.log(`  ${String(b.name).padEnd(14)} idx=${b.boneIndex} parent=${b.parentIndex}(${parent?.name ?? 'ROOT?'}) bind=(${bind?.x.toFixed(2)},${bind?.y.toFixed(2)}) len=${b.length?.toFixed(2)}`);
}
const content = poseAt(ef, 'Side strong', 10);
const skel = computeSkeleton(efRig, content.boneTransformList.map(transformToPose), { parentTip: false });
console.log('posed world positions @Side strong 10 (skipEmpty-style prev key):');
for (const [bi, w] of skel) {
  const b = idxToName.get(bi)!;
  console.log(`  ${String(b.name).padEnd(14)} world=(${w.world.x.toFixed(2)},${w.world.y.toFixed(2)},${w.world.z.toFixed(2)})`);
}

// --- Katsuro ---
const ka = JSON.parse(readFileSync(`${root}/Katsuro/character.txt`, 'utf8')) as any;
const kaRig = ka.animationRigs[0];
console.log('\nKatsuro bones:');
const kIdx = new Map(kaRig.bones.map((b: any) => [b.boneIndex, b]));
for (const b of kaRig.bones) {
  console.log(`  ${String(b.name).padEnd(14)} idx=${b.boneIndex} parent=${b.parentIndex}(${kIdx.get(b.parentIndex)?.name ?? 'ROOT?'}) len=${b.length?.toFixed(2)}`);
}
console.log('Katsuro stilt layers and configs:');
for (const layer of kaRig.animationRigLayers) {
  if (!/stilt/i.test(layer.name)) continue;
  console.log(` ${layer.name} (${layer.uniqueId})`);
  layer.configurationList.forEach((cfg: any, i: number) => {
    console.log(`   cfg[${i}] uid=${cfg.uniqueId} name=${cfg.name} bone=${cfg.boneIndices} rot=${cfg.boneRotations} pivots=(${cfg.boneCenterOfRotationFractionXs},${cfg.boneCenterOfRotationFractionYs})`);
  });
}
const walkContent = poseAt(ka, 'Walk', 99);
const wSkel = computeSkeleton(kaRig, walkContent.boneTransformList.map(transformToPose), { parentTip: false });
console.log('Katsuro posed world @Walk99:');
for (const [bi, w] of wSkel) {
  const b = kIdx.get(bi)!;
  if (/stilt|leg|calf|thigh|foot/i.test(b.name)) console.log(`  ${String(b.name).padEnd(14)} world=(${w.world.x.toFixed(2)},${w.world.y.toFixed(2)})`);
}
// what does the walk keyframe select for the stilt layers?
for (const fd of walkContent.layerFrameDatas) {
  const layer = kaRig.animationRigLayers.find((l: any) => l.uniqueId === fd.layerUniqueId);
  if (!/stilt/i.test(layer?.name ?? '')) continue;
  console.log(`  Walk99 ${layer.name}: state=${fd.layerConfigState} active=${fd.activeConfigUniqueId} rot=${fd.layerRotationMode} enabled=${fd.enabled}`);
}
