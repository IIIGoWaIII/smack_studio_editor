// Dump the stale-tid entries in Katsuro Walk and census cast-wide:
// how many animationRigKeyframesDict entries point at a non-existent or non-rig timeline,
// and do their values still carry rig-shaped content?
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';

const kai = JSON.parse(readFileSync(`${root}/Katsuro/character.txt`, 'utf8')) as any;
const walk = kai.animations.find((a: any) => a.name === 'Walk');
const keys: number[] = walk.animationRigKeyframesDict_keys;
const tids: number[] = walk.animationRigKeyframesDict_timelineIds;
const values: any[] = walk.animationRigKeyframesDict_values;
for (const f of [99, 100, 103, 109]) {
  for (let i = 0; i < keys.length; i++) {
    if (keys[i] !== f) continue;
    const v = values[i];
    const c0 = v.contentList?.[0];
    console.log(`Walk@${f} tid=${tids[i]}: contents=${v.contentList?.length} c0 fields=${c0 ? Object.keys(c0).join(',') : '-'}`);
    if (c0) {
      console.log(`   bones=${c0.boneTransformList?.length ?? '-'} layerFDs=${c0.layerFrameDatas?.length ?? '-'} rigId=${c0.animationRigUniqueId}`);
      if (c0.boneTransformList?.length) {
        console.log(`   bone0=${JSON.stringify(c0.boneTransformList[0]).slice(0, 200)}`);
      }
    }
    console.log(`   canvas: scale=${v.overrideCanvasScale} off=(${v.overrideCanvasOffsetX},${v.overrideCanvasOffsetY},${v.overrideCanvasOffsetZ}) tween=${v.tweenDisabled}`);
  }
}

// cast-wide census
const chars = readdirSync(root, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(`${root}/${d.name}/character.txt`))
  .map((d) => d.name);
let staleTid = 0, foreignType = 0, rigTid = 0, staleWithContent = 0, foreignWithContent = 0;
const rigBoneCounts = new Map<string, number>();
for (const c of chars) {
  const doc = JSON.parse(readFileSync(`${root}/${c}/character.txt`, 'utf8')) as any;
  const rigBones = doc.animationRigs[0].bones.length;
  rigBoneCounts.set(c, rigBones);
  for (const a of doc.animations) {
    const tls = new Map<number, any>((a.animationTimelines ?? []).map((t: any) => [t.timelineId, t]));
    const keys2: number[] = a.animationRigKeyframesDict_keys ?? [];
    const tids2: number[] = a.animationRigKeyframesDict_timelineIds ?? [];
    const values2: any[] = a.animationRigKeyframesDict_values ?? [];
    for (let i = 0; i < keys2.length; i++) {
      const tl = tls.get(tids2[i]);
      const hasContent = (values2[i]?.contentList?.length ?? 0) > 0;
      if (!tl) { staleTid++; if (hasContent) staleWithContent++; continue; }
      if (tl.timelineType !== 'AnimationRig') { foreignType++; if (hasContent) foreignWithContent++; continue; }
      rigTid++;
    }
  }
}
console.log(`\ncast-wide dict entries: rig-timeline=${rigTid} stale-tid=${staleTid} (with content ${staleWithContent}) foreign-type=${foreignType} (with content ${foreignWithContent})`);

// per-animation stale examples with content
let shown = 0;
for (const c of chars) {
  const doc = JSON.parse(readFileSync(`${root}/${c}/character.txt`, 'utf8')) as any;
  const rigBones = doc.animationRigs[0].bones.length;
  for (const a of doc.animations) {
    const tls = new Map<number, any>((a.animationTimelines ?? []).map((t: any) => [t.timelineId, t]));
    const keys2: number[] = a.animationRigKeyframesDict_keys ?? [];
    const tids2: number[] = a.animationRigKeyframesDict_timelineIds ?? [];
    const values2: any[] = a.animationRigKeyframesDict_values ?? [];
    for (let i = 0; i < keys2.length; i++) {
      const tl = tls.get(tids2[i]);
      const c0 = values2[i]?.contentList?.[0];
      if (!c0 || !c0.boneTransformList) continue;
      if (tl && tl.timelineType === 'AnimationRig') continue;
      if (c0.boneTransformList.length !== rigBones) continue; // only same-shape (dangerous) ones
      if (shown < 12) {
        shown++;
        console.log(`  ${c} ${a.name}@${keys2[i]} tid=${tids2[i]} (${tl ? tl.timelineType : 'STALE'}) bones=${c0.boneTransformList.length}==rigBones`);
      }
    }
  }
}
