// Probe 2: what the multi-content keyframes and NearestConfig entries actually contain.
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
const chars = readdirSync(root, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(`${root}/${d.name}/character.txt`))
  .map((d) => d.name);

interface NearestStat { matches: number; noMatch: number; uniqueValues: Set<number>; multi: number; multiMatch: number }

for (const c of chars) {
  const doc = JSON.parse(readFileSync(`${root}/${c}/character.txt`, 'utf8')) as Record<string, any>;
  const rigs = doc.animationRigs as any[];
  const rig = rigs[0];
  const nearest: NearestStat = { matches: 0, noMatch: 0, uniqueValues: new Set(), multi: 0, multiMatch: 0 };
  const rotNone: string[] = [];
  const overrideUsers: string[] = [];
  const rigTimelinesPerAnim: string[] = [];
  let emptyContent: string[] = [];
  let nearestActiveExamples: Array<{ anim: string; layer: string; acu: number; cfgIds: number[]; boneRot: number }> = [];

  for (const a of doc.animations as any[]) {
    const keys: number[] = a.animationRigKeyframesDict_keys;
    const values: any[] = a.animationRigKeyframesDict_values;
    const tids: number[] = a.animationRigKeyframesDict_timelineIds;
    const rigTls = (a.animationTimelines ?? []).filter((t: any) => t.timelineType === 'AnimationRig');
    if (rigTls.length !== 1 || keys.length) rigTimelinesPerAnim.push(`${a.name}: ${rigTls.length} rigTL, ${keys.length} keys`);
    // duplicates at same frame?
    const frameCount = new Map<number, number>();
    for (const k of keys) frameCount.set(k, (frameCount.get(k) ?? 0) + 1);
    const dups = [...frameCount.values()].filter((n) => n > 1).length;
    if (dups > 0) rigTimelinesPerAnim.push(`${a.name}: ${dups} frames with >1 entry`);

    for (let i = 0; i < keys.length; i++) {
      const v = values[i];
      if (!v.contentList?.length) { emptyContent.push(`${a.name}@${keys[i]} (tid=${tids[i]})`); continue; }
      if (v.overrideCanvasScale !== 1 || v.overrideCanvasOffsetX || v.overrideCanvasOffsetY || v.overrideCanvasOffsetZ) {
        overrideUsers.push(`${a.name}@${keys[i]}: scale=${v.overrideCanvasScale} off=(${v.overrideCanvasOffsetX},${v.overrideCanvasOffsetY},${v.overrideCanvasOffsetZ})`);
      }
      const content = v.contentList[0];
      for (const fd of content.layerFrameDatas ?? []) {
        if (fd.layerRotationMode === 'LAYERCONFIGROTATION_None') rotNone.push(`${a.name}@${keys[i]}:${fd.layerUniqueId}`);
        const st: string = fd.layerConfigState ?? '';
        const layer = (rig.animationRigLayers ?? []).find((l: any) => l.uniqueId === fd.layerUniqueId);
        const cfgIds: number[] = (layer?.configurationList ?? []).map((x: any) => x.uniqueId);
        if (st.includes('Nearest')) {
          nearest.uniqueValues.add(fd.activeConfigUniqueId);
          if (cfgIds.includes(fd.activeConfigUniqueId)) {
            nearest.matches++;
            if (cfgIds.length > 1) {
              nearest.multi++; nearest.multiMatch++;
              if (nearestActiveExamples.length < 4) nearestActiveExamples.push({ anim: a.name, layer: fd.layerUniqueId, acu: fd.activeConfigUniqueId, cfgIds, boneRot: 0 });
            }
          } else nearest.noMatch++;
        } else if (st.includes('Selected')) {
          if (cfgIds.includes(fd.activeConfigUniqueId)) nearest.matches++;
          else nearest.noMatch++;
        }
      }
    }
  }
  if (nearest.multi > 0 || rotNone.length || overrideUsers.length || emptyContent.length || rigTimelinesPerAnim.length) {
    console.log(`\n### ${c} rigs=${rigs.length} bones=${rig.bones.length} layers=${rig.animationRigLayers.length}`);
    console.log(` Nearest: match=${nearest.matches} noMatch=${nearest.noMatch} multiCfgMatch=${nearest.multi} acuUniques=${nearest.uniqueValues.size} sample=${[...nearest.uniqueValues].slice(0, 8)}`);
    if (nearestActiveExamples.length) console.log(' multiCfg Nearest examples:', JSON.stringify(nearestActiveExamples.slice(0, 3)));
    if (rotNone.length) console.log(` rotMode None x${rotNone.length}: ${rotNone.slice(0, 4).join(', ')}`);
    if (overrideUsers.length) console.log(` overrideCanvas x${overrideUsers.length}: ${overrideUsers.slice(0, 4).join(' | ')}`);
    if (emptyContent.length) console.log(` EMPTY contentList x${emptyContent.length}: ${emptyContent.slice(0, 3).join(', ')}`);
    if (rigTimelinesPerAnim.length) console.log(` timeline anomalies: ${rigTimelinesPerAnim.slice(0, 5).join(' | ')}`);
  }
}

// Kaien Up B frame 166: what are the 14 contents?
const kai = JSON.parse(readFileSync(`${root}/Kaien/character.txt`, 'utf8')) as any;
const rig = kai.animationRigs[0];
console.log(`\nKaien: rigs=${kai.animationRigs.length} rigIds=${kai.animationRigs.map((r: any) => r.uniqueId).join(',')} bones=${rig.bones.length} layers=${rig.animationRigLayers.length}`);
const upb = kai.animations.find((a: any) => a.name === 'Up B');
console.log(` Up B numFrames=${upb.numFrames} timelines=${JSON.stringify(upb.animationTimelines.map((t: any) => `${t.timelineId}:${t.timelineType}:${t.animationRigUniqueId}:${t.name}`))}`);
const i166 = upb.animationRigKeyframesDict_keys.indexOf(166);
const v = upb.animationRigKeyframesDict_values[i166];
console.log(` frame166 tid=${upb.animationRigKeyframesDict_timelineIds[i166]} contents=${v.contentList.length}`);
v.contentList.forEach((ct: any, j: number) => {
  const bones = ct.boneTransformList.length;
  const fds = ct.layerFrameDatas.length;
  const zSum = ct.boneTransformList.reduce((s: number, b: any) => s + Math.abs(b.z), 0);
  console.log(`  content[${j}] rig=${ct.animationRigUniqueId} bones=${bones} layerFDs=${fds} |z|sum=${zSum.toFixed(3)} firstBone=${JSON.stringify(ct.boneTransformList[0])?.slice(0, 120)}`);
});
// how many distinct boneTransformLists among the 14?
const sigs = new Set(v.contentList.map((ct: any) => JSON.stringify(ct.boneTransformList)));
console.log(` distinct boneTransformLists among contents: ${sigs.size}`);
const fdSigs = new Set(v.contentList.map((ct: any) => JSON.stringify(ct.layerFrameDatas)));
console.log(` distinct layerFrameDatas among contents: ${fdSigs.size}`);
