// Throwaway research script: quantify rig keyframe / config / canvas fields in shipped data.
// Usage: npx tsx tools/research-answer-data.ts <character folder ...>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

function inc(map: Map<string, number>, key: string, by = 1) {
  map.set(key, (map.get(key) ?? 0) + by);
}
function top(map: Map<string, number>, n = 12) {
  return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
}
const uniq = (xs: unknown[]) => [...new Set(xs.map((x) => JSON.stringify(x)))].slice(0, 12);

for (const folder of process.argv.slice(2)) {
  const doc = JSON.parse(readFileSync(join(folder, 'character.txt'), 'utf8')) as any;
  const name = folder.split(/[\\/]/).pop();
  const rigs: any[] = doc.animationRigs ?? [];
  const anims: any[] = doc.animations ?? [];
  console.log(`\n===== ${name}: rigs=${rigs.length} anims=${anims.length} version=${doc.versionNumber} =====`);
  console.log('project canvas:', JSON.stringify({
    scale: doc.scale, shieldScale: doc.shieldScale,
    globalCanvasScale: doc.globalCanvasScale,
    globalCanvasOffsetX: doc.globalCanvasOffsetX,
    globalCanvasOffsetY: doc.globalCanvasOffsetY,
    globalCanvasOffsetZ: doc.globalCanvasOffsetZ,
  }));
  console.log('project top-level keys:', Object.keys(doc).join(','));
  for (let ri = 0; ri < rigs.length; ri++) {
    const rig = rigs[ri];
    const layers: any[] = rig.animationRigLayers ?? [];
    console.log(`rig[${ri}] id=${rig.uniqueId} name=${rig.name} bones=${(rig.bones ?? []).length} layers=${layers.length} configCount=${layers.reduce((s, l) => s + (l.configurationList ?? []).length, 0)}`);
    if (ri === 0) {
      for (const l of layers) {
        const c = l.configurationList ?? [];
        if (c.length < 2) continue;
        console.log(`  multi-config layer ${l.uniqueId} (${l.name}): ${c.map((x) => `${x.uniqueId}:${x.name}`).join(' | ')}`);
      }
    }
  }
  const states = new Map<string, number>();
  const rotModes = new Map<string, number>();
  const contentLens = new Map<string, number>();
  const contentRigMismatch = new Map<string, number>();
  const activeByState = new Map<string, Map<string, number>>();
  const multiConfigNear = new Map<string, number>();
  const overrideS = new Map<string, number>();
  const overrideO = new Map<string, number>();
  const tlFlags = new Map<string, number>();
  const tlExtraKeys = new Map<string, number>();
  const contentKeys = new Map<string, number>();
  const valueKeys = new Map<string, number>();
  let totalFrames = 0, totalValue = 0, totalContents = 0;
  let validActive = 0, nearActive = 0, nearFrames = 0, nearVaries = 0, nearAllSame = 0;
  let timelineIdMismatch = 0, rigContentIndexMismatch = 0;
  let contentRigIdZero = 0;
  const examples: string[] = [];
  for (const a of anims) {
    const keys: number[] = a.animationRigKeyframesDict_keys ?? [];
    const tids: number[] = a.animationRigKeyframesDict_timelineIds ?? [];
    const values: any[] = a.animationRigKeyframesDict_values ?? [];
    const tls: any[] = a.animationTimelines ?? [];
    totalFrames += keys.length;
    totalValue += values.length;
    for (const t of tls) {
      inc(tlFlags, `type=${t.timelineType}:isEffect=${t.isEffectLayer}:enabledInGame=${t.enabledInGame}`);
      for (const k of Object.keys(t)) if (/override|effect|global|canvas|scale/i.test(k)) inc(tlExtraKeys, k);
    }
    for (let i = 0; i < values.length; i++) {
      const v = values[i];
      for (const k of Object.keys(v)) inc(valueKeys, k);
      inc(contentLens, String((v.contentList ?? []).length));
      inc(overrideS, `scale=${v.overrideCanvasScale}`);
      inc(overrideO, `x=${v.overrideCanvasOffsetX},y=${v.overrideCanvasOffsetY},z=${v.overrideCanvasOffsetZ},tweenDisabled=${v.tweenDisabled}`);
      const list: any[] = v.contentList ?? [];
      totalContents += list.length;
      for (let ci = 0; ci < list.length; ci++) {
        const c = list[ci];
        for (const k of Object.keys(c)) inc(contentKeys, k);
        const rigId = c.animationRigUniqueId;
        inc(contentRigMismatch, `idx=${ci}:rig=${rigId}`);
        if (ci === 0 && rigId && rigs[0] && rigId !== rigs[0].uniqueId) rigContentIndexMismatch++;
        if (!rigId) contentRigIdZero++;
        const tid = tids[i];
        if (tid !== undefined && c.timelineId !== undefined && c.timelineId !== tid) timelineIdMismatch++;
        if (ci !== 0) continue;
        for (const fd of c.layerFrameDatas ?? []) {
          const st = fd.layerConfigState ?? '(none)';
          inc(states, st);
          inc(rotModes, fd.layerRotationMode ?? '(none)');
          const key = `${st}:active=${fd.activeConfigUniqueId}`;
          if (!activeByState.has(st)) activeByState.set(st, new Map());
          inc(activeByState.get(st)!, String(fd.activeConfigUniqueId));
          if (st.includes('Nearest')) {
            nearFrames++;
            const layer = rigs[0]?.animationRigLayers?.find((l: any) => l.uniqueId === fd.layerUniqueId);
            const ids = (layer?.configurationList ?? []).map((x: any) => x.uniqueId);
            if (ids.length > 1) {
              inc(multiConfigNear, `${layer.uniqueId}:${ids.join('/')}:active=${fd.activeConfigUniqueId}:enabled=${fd.enabled}`);
              if (ids.includes(fd.activeConfigUniqueId)) validActive++;
            }
          }
        }
      }
    }
    // Detect per-layer activeConfigUniqueId variation across frames for NearestConfig
    const byLayer = new Map<string, Set<string>>();
    for (const v of values) for (const c of v.contentList ?? []) for (const fd of c.layerFrameDatas ?? []) {
      if (!(fd.layerConfigState ?? '').includes('Nearest')) continue;
      if (!byLayer.has(fd.layerUniqueId)) byLayer.set(fd.layerUniqueId, new Set());
      byLayer.get(fd.layerUniqueId)!.add(String(fd.activeConfigUniqueId));
    }
    for (const [lid, s] of byLayer) {
      if (s.size > 1) { nearVaries++; if (examples.length < 12) examples.push(`${name}/${a.name}/${lid}: ${[...s].join(',')}`); }
      else nearAllSame++;
    }
  }
  console.log('rig keyframe frames:', totalFrames, 'values:', totalValue, 'contents:', totalContents);
  console.log('contentList lengths:', JSON.stringify(top(contentLens)));
  console.log('content[0].animationRigUniqueId vs rigs:', JSON.stringify(top(contentRigMismatch)));
  console.log('content[0] rig != rigs[0] count:', rigContentIndexMismatch, 'empty rigId:', contentRigIdZero, 'timelineId mismatch:', timelineIdMismatch);
  console.log('layerConfigState:', JSON.stringify(top(states)));
  console.log('layerRotationMode:', JSON.stringify(top(rotModes)));
  console.log('active config by state:', JSON.stringify([...activeByState.entries()].map(([s, m]) => [s, top(m, 8)])));
  console.log('NearestConfig frames:', nearFrames, 'multi-config active valid:', validActive);
  console.log('multi-config NearestConfig samples:', JSON.stringify(top(multiConfigNear, 10)));
  console.log('anims where Nearest active varies per layer:', nearVaries, 'same:', nearAllSame);
  if (examples.length) console.log('  vary examples:', examples.join(' ; '));
  console.log('overrideCanvasScale values:', JSON.stringify(top(overrideS, 10)));
  console.log('overrideCanvasOffset values:', JSON.stringify(top(overrideO, 10)));
  console.log('timeline flags:', JSON.stringify(top(tlFlags, 14)));
  console.log('timeline override/effect keys:', JSON.stringify(top(tlExtraKeys, 20)));
  console.log('content keys:', JSON.stringify([...contentKeys.keys()].join(',')));
  console.log('value keys:', JSON.stringify([...valueKeys.keys()].join(',')));
}
