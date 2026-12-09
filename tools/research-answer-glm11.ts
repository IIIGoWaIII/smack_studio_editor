// Final checks: bake coverage inside empty-content ranges; full diff of the two values at
// Katsuro Walk@99; bindRotationMatrices per config.
import { readFileSync } from 'node:fs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';

const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';

// (a) Antagon Idle + Katsuro Walk: which frames have bakes, and do they cover the empty ranges?
for (const [c, anim, lo, hi] of [
  ['Antagon', 'Idle', 102, 133] as const,
  ['Katsuro', 'Walk', 78, 98] as const,
  ['Nimbi', 'Idle', 69, 79] as const,
]) {
  const dir = `${root}/${c}`;
  const doc = JSON.parse(readFileSync(`${dir}/character.txt`, 'utf8')) as any;
  const idx = toTopLeftOrigin(await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`))), [4096, 4096]);
  const ai = doc.animations.findIndex((a: any) => a.name === anim);
  const inRange: number[] = [];
  for (let f = lo; f <= hi; f++) if (idx.byName.has(`Baked_Animation_${ai}_${f}`)) inRange.push(f);
  console.log(`${c} ${anim}: bakes inside [${lo},${hi}]: ${inRange.join(',') || 'NONE'}`);
}

// (b) full diff of the two values at Katsuro Walk@99
const ka = JSON.parse(readFileSync(`${root}/Katsuro/character.txt`, 'utf8')) as any;
const walk = ka.animations.find((a: any) => a.name === 'Walk');
const keys: number[] = walk.animationRigKeyframesDict_keys;
const tids: number[] = walk.animationRigKeyframesDict_timelineIds;
const values: any[] = walk.animationRigKeyframesDict_values;
const at99: number[] = [];
for (let i = 0; i < keys.length; i++) if (keys[i] === 99) at99.push(i);
console.log(`\nKatsuro Walk@99 entries: ${at99.map((i) => `idx${i} tid=${tids[i]}`).join(' ')}`);
if (at99.length === 2) {
  const c1 = values[at99[0]].contentList[0];
  const c2 = values[at99[1]].contentList[0];
  let maxD = 0; let maxWhere = '';
  const byIdx = new Map(c2.boneTransformList.map((b: any) => [b.boneIndex, b]));
  for (const b of c1.boneTransformList) {
    const o = byIdx.get(b.boneIndex)!;
    for (const f of ['x', 'y', 'z', 'depthOffset'] as const) {
      if (Math.abs(b[f] - o[f]) > maxD) { maxD = Math.abs(b[f] - o[f]); maxWhere = `bone${b.boneIndex}.${f} ${b[f]} vs ${o[f]}`; }
    }
    for (const f of ['x', 'y', 'z', 'w'] as const) {
      if (Math.abs(b.rotationQuat[f] - o.rotationQuat[f]) > maxD) { maxD = Math.abs(b.rotationQuat[f] - o.rotationQuat[f]); maxWhere = `bone${b.boneIndex}.quat.${f} ${b.rotationQuat[f]} vs ${o.rotationQuat[f]}`; }
    }
  }
  const fdDiffer = JSON.stringify(c1.layerFrameDatas) !== JSON.stringify(c2.layerFrameDatas);
  console.log(`max field delta between the two values: ${maxD.toExponential(3)} at ${maxWhere}; layerFrameDatas differ: ${fdDiffer}`);
}

// (c) bindRotationMatrices per config
const ari = JSON.parse(readFileSync(`${root}/Ari/character.txt`, 'utf8')) as any;
const ariRig = ari.animationRigs[0];
const head = ariRig.animationRigLayers.find((l: any) => l.name === 'head');
console.log('\nAri head bindRotationMatrices per config:');
head.configurationList.forEach((cfg: any, i: number) => {
  const s = JSON.stringify(cfg.bindRotationMatrices);
  console.log(` cfg${i} ${cfg.name}: len=${cfg.bindRotationMatrices?.length} ${s?.slice(0, 140)}`);
});
const kaRig = ka.animationRigs[0];
const stiltL = kaRig.animationRigLayers.find((l: any) => l.name === 'stiltL');
console.log('Katsuro stiltL bindRotationMatrices per config:');
stiltL.configurationList.forEach((cfg: any, i: number) => {
  console.log(` cfg${i} ${cfg.name}: ${JSON.stringify(cfg.bindRotationMatrices)?.slice(0, 140)}`);
});

// (d) Katsuro root bind quaternion vs posed, and Eben&Flo root
for (const [c, rig] of [['Katsuro', kaRig] as const]) {
  const rootBind = rig.bindTransformList.find((t: any) => t.boneIndex === 0);
  console.log(`\n${c} root BIND quat: ${JSON.stringify(rootBind.rotationQuat)} x=${rootBind.x} y=${rootBind.y}`);
  const c99 = values[at99[at99.length - 1]].contentList[0];
  const root99 = c99.boneTransformList.find((b: any) => b.boneIndex === 0);
  console.log(`${c} root WALK99 quat: ${JSON.stringify(root99.rotationQuat)} x=${root99.x} y=${root99.y}`);
}
const ef = JSON.parse(readFileSync(`${root}/Eben & Flo/character.txt`, 'utf8')) as any;
const efRig = ef.animationRigs[0];
const efRootBind = efRig.bindTransformList.find((t: any) => t.boneIndex === 0);
const ss = ef.animations.find((a: any) => a.name === 'Side strong');
const ssKeys: number[] = ss.animationRigKeyframesDict_keys;
const ssValues: any[] = ss.animationRigKeyframesDict_values;
let prevI = 0;
for (let i = 0; i < ssKeys.length; i++) if (ssKeys[i] <= 10) prevI = i;
const efRoot10 = ssValues[prevI].contentList[0].boneTransformList.find((b: any) => b.boneIndex === 0);
console.log(`Eben&Flo root BIND quat: ${JSON.stringify(efRootBind.rotationQuat)} x=${efRootBind.x} y=${efRootBind.y}`);
console.log(`Eben&Flo root SS@${ssKeys[prevI]} quat: ${JSON.stringify(efRoot10.rotationQuat)} x=${efRoot10.x} y=${efRoot10.y}`);
