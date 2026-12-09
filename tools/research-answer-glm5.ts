// Census of duplicate (frame, timelineId) entries in animationRigKeyframesDict, cast-wide,
// and how much the two values differ. Also Eben & Flo Side strong content structure.
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
const chars = readdirSync(root, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(`${root}/${d.name}/character.txt`))
  .map((d) => d.name);

let totalDupFrames = 0;
const perChar: string[] = [];
const examples: Array<{ c: string; anim: string; frame: number; tids: number[]; maxBoneDelta: number; layersDiffer: number; canvasDiffer: boolean }> = [];

for (const c of chars) {
  const doc = JSON.parse(readFileSync(`${root}/${c}/character.txt`, 'utf8')) as any;
  let dupFrames = 0;
  const seen = new Map<string, number>();
  for (const a of doc.animations) {
    const keys: number[] = a.animationRigKeyframesDict_keys;
    const tids: number[] = a.animationRigKeyframesDict_timelineIds;
    const values: any[] = a.animationRigKeyframesDict_values;
    seen.clear();
    for (let i = 0; i < keys.length; i++) {
      const k = `${keys[i]}:${tids[i]}`;
      const first = seen.get(k);
      if (first === undefined) { seen.set(k, i); continue; }
      dupFrames++;
      const v1 = values[first]!;
      const v2 = values[i]!;
      const c1 = v1.contentList?.[0];
      const c2 = v2.contentList?.[0];
      let maxBone = 0;
      if (c1 && c2) {
        const byIdx = new Map(c2.boneTransformList.map((b: any) => [b.boneIndex, b]));
        for (const b of c1.boneTransformList) {
          const o = byIdx.get(b.boneIndex);
          if (!o) continue;
          for (const f of ['x', 'y', 'z', 'depthOffset'] as const) maxBone = Math.max(maxBone, Math.abs(b[f] - o[f]));
        }
      }
      const l1 = JSON.stringify(c1?.layerFrameDatas ?? []);
      const l2 = JSON.stringify(c2?.layerFrameDatas ?? []);
      let layersDiffer = 0;
      if (l1 !== l2 && c1 && c2) {
        for (let li = 0; li < c1.layerFrameDatas.length; li++) {
          if (JSON.stringify(c1.layerFrameDatas[li]) !== JSON.stringify(c2.layerFrameDatas[li])) layersDiffer++;
        }
      }
      const canvasDiffer = v1.overrideCanvasScale !== v2.overrideCanvasScale
        || v1.overrideCanvasOffsetX !== v2.overrideCanvasOffsetX
        || v1.overrideCanvasOffsetY !== v2.overrideCanvasOffsetY
        || v1.overrideCanvasOffsetZ !== v2.overrideCanvasOffsetZ
        || !!v1.tweenDisabled !== !!v2.tweenDisabled;
      if (examples.length < 40) {
        examples.push({ c, anim: a.name, frame: keys[i], tids: [tids[first], tids[i]], maxBoneDelta: +maxBone.toFixed(4), layersDiffer, canvasDiffer });
      }
    }
  }
  if (dupFrames) perChar.push(`${c}: ${dupFrames}`);
  totalDupFrames += dupFrames;
}
console.log('duplicate (frame,tid) entries cast-wide:', totalDupFrames);
console.log(perChar.join(' | '));
console.log('examples (first 25):');
for (const e of examples.slice(0, 25)) console.log(' ', JSON.stringify(e));

// Katsuro Walk: what exactly are the two entries at frame 99?
const kai = JSON.parse(readFileSync(`${root}/Katsuro/character.txt`, 'utf8')) as any;
const walk = kai.animations.find((a: any) => a.name === 'Walk');
const keys: number[] = walk.animationRigKeyframesDict_keys;
const tids: number[] = walk.animationRigKeyframesDict_timelineIds;
console.log('\nKatsuro Walk timeline map:', walk.animationTimelines.map((t: any) => `${t.timelineId}:${t.timelineType}`).join(' '));
console.log('Katsuro Walk (frame,tid) list:', keys.map((k, i) => `(${k},${tids[i]})`).join(' '));
// Eben & Flo Side strong: contents of one keyframe
const ef = JSON.parse(readFileSync(`${root}/Eben & Flo/character.txt`, 'utf8')) as any;
const ss = ef.animations.find((a: any) => a.name === 'Side strong');
const ssKeys: number[] = ss.animationRigKeyframesDict_keys;
console.log('\nEben&Flo Side strong keys:', ssKeys.join(','));
console.log('(frame,tid):', ssKeys.map((k, i) => `(${k},${ss.animationRigKeyframesDict_timelineIds[i]},n=${ss.animationRigKeyframesDict_values[i].contentList.length})`).join(' '));
// canvas overrides on that animation
ssKeys.forEach((k, i) => {
  const v = ss.animationRigKeyframesDict_values[i];
  if (v.overrideCanvasScale !== 1 || v.overrideCanvasOffsetX || v.overrideCanvasOffsetY || v.overrideCanvasOffsetZ) {
    console.log(`  f${k}: scale=${v.overrideCanvasScale} off=(${v.overrideCanvasOffsetX},${v.overrideCanvasOffsetY},${v.overrideCanvasOffsetZ}) tweenDisabled=${v.tweenDisabled}`);
  }
});
// does the flagged timeline exist?
console.log('Side strong timelines with overrideGlobalCanvasSettings=true:',
  ss.animationTimelines.filter((t: any) => t.overrideGlobalCanvasSettings).map((t: any) => `${t.timelineId}:${t.timelineType}`).join(' '));
