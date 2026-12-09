// Whole-corpus keyframe depth statistics, counted per animation-rig keyframe (one
// dict value = one frame snapshot containing one content per layer).
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const root = process.argv[2] ?? 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
const chars = readdirSync(root, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(`${root}/${d.name}/character.txt`))
  .map((d) => d.name);

const t = {
  frames: 0, bones: 0, zNz: 0, dNz: 0, bothNz: 0, szNot1: 0, applyTrue: 0, applyFalse: 0, applyMissing: 0,
};
let zMin = 1e9, zMax = -1e9, dMin = 1e9, dMax = -1e9;
const perFrameZ: number[] = [], perFrameD: number[] = [], perFrameBones: number[] = [];
const szVals = new Set<number>();
const perChar: string[] = [];
const animRows: Array<{ c: string; anim: string; frames: number; zPerFrame: number; dPerFrame: number }> = [];

for (const c of chars) {
  const doc = JSON.parse(readFileSync(`${root}/${c}/character.txt`, 'utf8'));
  let cf = 0, cz = 0, cd = 0;
  for (const a of doc.animations ?? []) {
    let af = 0, az = 0, ad = 0;
    for (const v of a.animationRigKeyframesDict_values ?? []) {
      t.frames++; af++; cf++;
      let fz = 0, fd = 0, fb = 0;
      for (const content of v.contentList ?? [])
        for (const bt of content.boneTransformList ?? []) {
          t.bones++; fb++;
          if (bt.z !== 0) { t.zNz++; fz++; az++; cz++; zMin = Math.min(zMin, bt.z); zMax = Math.max(zMax, bt.z); }
          if (bt.depthOffset !== 0) { t.dNz++; fd++; ad++; cd++; dMin = Math.min(dMin, bt.depthOffset); dMax = Math.max(dMax, bt.depthOffset); }
          if (bt.z !== 0 && bt.depthOffset !== 0) t.bothNz++;
          if (bt.scaleZ !== 1) { t.szNot1++; szVals.add(bt.scaleZ); }
          if (bt.applyScaleToChildren === undefined) t.applyMissing++;
          else if (bt.applyScaleToChildren) t.applyTrue++;
          else t.applyFalse++;
        }
      perFrameZ.push(fz); perFrameD.push(fd); perFrameBones.push(fb);
    }
    if (af >= 10) animRows.push({ c, anim: a.name, frames: af, zPerFrame: +(az / af).toFixed(2), dPerFrame: +(ad / af).toFixed(2) });
  }
  perChar.push(`${c}: frames=${cf} bonesWithZ=${cz} bonesWithDepth=${cd}`);
}
const mean = (a: number[]) => +(a.reduce((s, v) => s + v, 0) / a.length).toFixed(2);
const q = (a: number[], p: number) => a.slice().sort((x, y) => x - y)[Math.floor((a.length - 1) * p)]!;
console.log(perChar.join('\n'));
console.log(JSON.stringify({
  ...t,
  zPct: +((t.zNz / t.bones) * 100).toFixed(2),
  dPct: +((t.dNz / t.bones) * 100).toFixed(2),
  bonesPerFrame: mean(perFrameBones),
  zPerFrame: { mean: mean(perFrameZ), p50: q(perFrameZ, 0.5), p90: q(perFrameZ, 0.9), p99: q(perFrameZ, 0.99), max: Math.max(...perFrameZ) },
  dPerFrame: { mean: mean(perFrameD), p50: q(perFrameD, 0.5), p90: q(perFrameD, 0.9), p99: q(perFrameD, 0.99), max: Math.max(...perFrameD) },
  framesWithNoZ: perFrameZ.filter((v) => v === 0).length,
  framesWithNoD: perFrameD.filter((v) => v === 0).length,
  zRange: [+zMin.toFixed(4), +zMax.toFixed(4)],
  dRange: [+dMin.toFixed(3), +dMax.toFixed(3)],
  scaleZDistinct: szVals.size,
  scaleZExamples: [...szVals].slice(0, 6),
}, null, 1));
console.log('animations with the most per-frame depth authoring:');
for (const a of animRows.sort((x, y) => y.dPerFrame - x.dPerFrame).slice(0, 6)) console.log(' ', a);
