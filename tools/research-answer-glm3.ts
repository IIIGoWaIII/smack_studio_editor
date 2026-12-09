// Probe 3: timeline interleave in animationRigKeyframesDict, content[0] vs content[last],
// and multi-config layer shapes for NearestConfig semantics.
import { readFileSync } from 'node:fs';

const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';

// --- Antagon Idle: the full (frame, tid) interleave ---
const ant = JSON.parse(readFileSync(`${root}/Antagon/character.txt`, 'utf8')) as any;
const idle = ant.animations.find((a: any) => a.name === 'Idle');
console.log('Antagon Idle numFrames=', idle.numFrames);
console.log(' timelines:', idle.animationTimelines.map((t: any) => `${t.timelineId}:${t.timelineType}`).join(' '));
const rows = idle.animationRigKeyframesDict_keys.map((k: number, i: number) => ({
  f: k, tid: idle.animationRigKeyframesDict_timelineIds[i], n: idle.animationRigKeyframesDict_values[i].contentList.length,
}));
console.log(' (frame,tid,contentLen):', rows.map((r) => `(${r.f},${r.tid},${r.n})`).join(' '));
const i101 = idle.animationRigKeyframesDict_keys.indexOf(101);
console.log(' Idle@101 value JSON:', JSON.stringify(idle.animationRigKeyframesDict_values[i101]).slice(0, 400));

// --- Kaien Up B frame 166: which contents differ ---
const kai = JSON.parse(readFileSync(`${root}/Kaien/character.txt`, 'utf8')) as any;
const upb = kai.animations.find((a: any) => a.name === 'Up B');
const i166 = upb.animationRigKeyframesDict_keys.indexOf(166);
const v = upb.animationRigKeyframesDict_values[i166];
const groups = new Map<string, number[]>();
v.contentList.forEach((ct: any, j: number) => {
  const sig = JSON.stringify(ct);
  if (!groups.has(sig)) groups.set(sig, []);
  groups.get(sig)!.push(j);
});
console.log(`\nKaien UpB@166: ${groups.size} distinct contents, indices:`, [...groups.values()]);
// where do the two groups differ?
const g = [...groups.keys()];
if (g.length === 2) {
  const a = JSON.parse(g[0]) as any, b = JSON.parse(g[1]) as any;
  for (let bi = 0; bi < a.boneTransformList.length; bi++) {
    const x = a.boneTransformList[bi], y = b.boneTransformList[bi];
    const diffs = (['x','y','z','rotation','tilt','spin','scaleX','scaleY','depthOffset'] as const).filter((k) => Math.abs((x[k] as number) - (y[k] as number)) > 1e-9);
    if (diffs.length || JSON.stringify(x.rotationQuat) !== JSON.stringify(y.rotationQuat)) {
      console.log(`  bone ${x.boneIndex} differs: ${diffs.map((d) => `${d}: ${x[d]} -> ${y[d]}`).join(', ')}`);
    }
  }
}
// distribution of contentList lengths for Kaien UpB overall, and do first/last ever differ?
let firstNeLast = 0, total = 0;
for (const a of kai.animations as any[]) {
  for (const val of a.animationRigKeyframesDict_values as any[]) {
    if (val.contentList?.length > 1) {
      total++;
      const c0 = JSON.stringify(val.contentList[0]);
      const cN = JSON.stringify(val.contentList[val.contentList.length - 1]);
      if (c0 !== cN) firstNeLast++;
    }
  }
}
console.log(`Kaien: multi-content keyframes=${total}, first!=last=${firstNeLast}`);

// --- cast-wide: first vs last content ---
let castMulti = 0, castDiff = 0, castDiffChars = new Set<string>();
for (const c of ['Antagon', 'Ari', 'Buster', 'Cora', 'Dagen', 'Eben & Flo', 'Fintail', 'Galvan', 'Granite', 'Katsuro', 'Lotus', 'Lucille', 'Nimbi', 'Spry', 'Tate']) {
  const doc = JSON.parse(readFileSync(`${root}/${c}/character.txt`, 'utf8')) as any;
  for (const a of doc.animations as any[]) {
    for (const val of a.animationRigKeyframesDict_values as any[]) {
      if (val.contentList?.length > 1) {
        castMulti++;
        if (JSON.stringify(val.contentList[0]) !== JSON.stringify(val.contentList[val.contentList.length - 1])) {
          castDiff++; castDiffChars.add(c);
        }
      }
    }
  }
}
console.log(`cast-wide multi-content keyframes=${castMulti}, first!=last=${castDiff}, chars=${[...castDiffChars].join(',')}`);

// --- Ari: multi-config layers, their configs, and Nearest frames on them ---
const ari = JSON.parse(readFileSync(`${root}/Ari/character.txt`, 'utf8')) as any;
const rig = ari.animationRigs[0];
console.log(`\nAri layers with >1 config:`);
for (const layer of rig.animationRigLayers) {
  if (layer.configurationList.length > 1) {
    console.log(` ${layer.name} (${layer.uniqueId}) enabled=${layer.enabled}`);
    layer.configurationList.forEach((cfg: any, i: number) => {
      const { uniqueId, name, boneIndices, boneRotations, boneTilts, boneSpins, maxDepthFront, maxDepthBack } = cfg;
      console.log(`   cfg[${i}] uid=${uniqueId} name=${JSON.stringify(name)} boneIndices=${JSON.stringify(boneIndices)} rot=${JSON.stringify(boneRotations)} tilt=${JSON.stringify(boneTilts)} spin=${JSON.stringify(boneSpins)} mdf=${maxDepthFront} mdb=${maxDepthBack}`);
    });
  }
}
// which keyframes put multi-config layers in Nearest state?
console.log(' Ari keyframes whose Nearest layer sits on a multi-config layer:');
let shown = 0;
for (const a of ari.animations as any[]) {
  for (let i = 0; i < a.animationRigKeyframesDict_keys.length; i++) {
    const val = a.animationRigKeyframesDict_values[i];
    const content = val.contentList?.[0];
    if (!content) continue;
    for (const fd of content.layerFrameDatas ?? []) {
      if (!String(fd.layerConfigState).includes('Nearest')) continue;
      const layer = rig.animationRigLayers.find((l: any) => l.uniqueId === fd.layerUniqueId);
      if (layer && layer.configurationList.length > 1 && shown < 8) {
        shown++;
        console.log(`  ${a.name}@${a.animationRigKeyframesDict_keys[i]} layer=${layer.name} cfgs=${layer.configurationList.map((x: any) => x.name).join('/')}`);
      }
    }
  }
}

// --- full field list of a LayerConfig and a LayerFrameData, and Nimbi rotMode=None layers ---
const anyCfg = rig.animationRigLayers[0].configurationList[0];
console.log('\nLayerConfig fields:', Object.keys(anyCfg).join(','));
const anyFd = ari.animations[0].animationRigKeyframesDict_values[0].contentList[0].layerFrameDatas[0];
console.log('LayerFrameData fields:', Object.keys(anyFd).join(','));
const nim = JSON.parse(readFileSync(`${root}/Nimbi/character.txt`, 'utf8')) as any;
const nimRig = nim.animationRigs[0];
for (const nm of ['Layer6', 'Layer7']) {
  const layer = nimRig.animationRigLayers.find((l: any) => l.name === nm || l.uniqueId === nm);
  if (layer) console.log(`Nimbi ${nm}: uniqueId=${layer.uniqueId} enabled=${layer.enabled} configs=${layer.configurationList.map((x: any) => `${x.uniqueId}:${x.name}`).join(',')}`);
}
