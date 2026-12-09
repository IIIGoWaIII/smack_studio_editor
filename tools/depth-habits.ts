// Depth authoring habits: is depthOffset a per-bone default or animated? how many
// bones per frame carry a real z at different thresholds? what is bone.depth used for?
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const root = process.argv[2] ?? 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
const chars = readdirSync(root, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(`${root}/${d.name}/character.txt`))
  .map((d) => d.name);

const framesByChar: Record<string, { z: number[]; d: number[] }[]> = {};
const constancy: number[] = [];
const distinctPerBone: number[] = [];
const boneDepth = new Map<number, number>();
let bindTrue = 0, bindFalse = 0;

for (const c of chars) {
  const doc = JSON.parse(readFileSync(`${root}/${c}/character.txt`, 'utf8'));
  for (const rig of doc.animationRigs ?? []) {
    for (const bt of rig.bindTransformList ?? []) {
      if (bt.applyScaleToChildren) bindTrue++; else bindFalse++;
      boneDepth.set(bt.boneIndex, (rig.bones.find((b: any) => b.boneIndex === bt.boneIndex) ?? {}).depth ?? -1);
    }
    // per-bone value distribution across all keyframes of this character
    const byBone = new Map<number, number[]>();
    for (const a of doc.animations ?? [])
      for (const v of a.animationRigKeyframesDict_values ?? []) {
        let zr = 0, dr = 0;
        for (const content of v.contentList ?? [])
          for (const bt of content.boneTransformList ?? []) {
            if (Math.abs(bt.z) >= 0.01) zr++;
            if (Math.abs(bt.depthOffset) >= 0.01) dr++;
            byBone.set(bt.boneIndex, [...(byBone.get(bt.boneIndex) ?? []), bt.depthOffset]);
          }
        (framesByChar[c] ??= []).push({ z: [zr], d: [dr] });
      }
    for (const vals of byBone.values()) {
      const counts = new Map<number, number>();
      for (const v of vals) counts.set(v, (counts.get(v) ?? 0) + 1);
      const modal = Math.max(...counts.values());
      constancy.push(modal / vals.length);
      distinctPerBone.push(new Set(vals).size);
    }
  }
}
const mean = (a: number[]) => +(a.reduce((s, v) => s + v, 0) / a.length).toFixed(2);
const q = (a: number[], p: number) => a.slice().sort((x, y) => x - y)[Math.floor((a.length - 1) * p)]!;
console.log('bones analysed', constancy.length);
console.log('depthOffset modal share per bone: mean', mean(constancy), 'p50', +q(constancy, 0.5).toFixed(3), 'frac>=0.9', +((constancy.filter((v) => v >= 0.9).length / constancy.length) * 100).toFixed(1) + '%');
console.log('distinct depthOffset values per bone: mean', mean(distinctPerBone), 'p50', q(distinctPerBone, 0.5), 'p90', q(distinctPerBone, 0.9), 'max', Math.max(...distinctPerBone));
const allFrames = Object.values(framesByChar).flat();
const zc = allFrames.map((f) => f.z[0]!), dc = allFrames.map((f) => f.d[0]!);
console.log('bones/frame with |z|>=0.01: mean', mean(zc), 'p50', q(zc, 0.5), 'p90', q(zc, 0.9));
console.log('bones/frame with |d|>=0.01: mean', mean(dc), 'p50', q(dc, 0.5), 'p90', q(dc, 0.9));
console.log('bindTransformList applyScaleToChildren true/false:', bindTrue, bindFalse);
const depths = [...boneDepth.values()];
console.log('bone.depth distinct', new Set(depths).size, 'min', Math.min(...depths), 'max', Math.max(...depths));
