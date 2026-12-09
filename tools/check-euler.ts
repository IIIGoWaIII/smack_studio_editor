import { readFileSync } from 'node:fs';
import { decomposeUE, toRenderQuat } from '../packages/core/src/rig';

const dir = 'Ari-character_ref';
const doc = JSON.parse(readFileSync(`${dir}/character.txt`, 'utf8'));
const anim = doc.animations.find((a: any) => a.name === 'Idle');
const rig = doc.animationRigs[0];
const hipTransform = (frame: number) => {
  const keys: number[] = anim.animationRigKeyframesDict_keys;
  const i = keys.indexOf(frame);
  const v = anim.animationRigKeyframesDict_values[i];
  return v.contentList[0].boneTransformList.find((b: any) => b.boneIndex === 0);
};
for (const f of [0, 39, 41]) {
  const t = hipTransform(f);
  if (!t) {
    console.log(f, 'no key');
    continue;
  }
  const d = decomposeUE(toRenderQuat(t.rotationQuat));
  console.log(
    `frame ${f} hip quat ${JSON.stringify(t.rotationQuat)} -> rotation(tilt,roll,spin)=`,
    d.tilt.toFixed(2),
    d.roll.toFixed(2),
    d.spin.toFixed(2),
    ' stored rot/tilt/spin',
    t.rotation?.toFixed(2),
    t.tilt?.toFixed(2),
    t.spin?.toFixed(2),
  );
}
console.log('rig bind hip', JSON.stringify(rig.bindTransformList[0].rotationQuat));
