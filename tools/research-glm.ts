// Throwaway research script: measure shipped character.txt structure against our parser assumptions.
// Run: npx tsx tools/research-glm.ts [characterName]
import fs from 'node:fs';
import path from 'node:path';

const ROOT = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';

type Any = Record<string, any>;

function loadCharacter(name: string): Any {
  return JSON.parse(fs.readFileSync(path.join(ROOT, name, 'character.txt'), 'utf8')) as Any;
}

function keyset(v: Any): string[] {
  return Object.keys(v).sort();
}

function hist<T>(items: T[], key: (t: T) => string): Map<string, number> {
  const m = new Map<string, number>();
  for (const it of items) m.set(key(it), (m.get(key(it)) ?? 0) + 1);
  return m;
}

function printHist(title: string, m: Map<string, number>, total?: number): void {
  const sum = [...m.values()].reduce((a, b) => a + b, 0);
  console.log(`${title} (n=${sum}${total !== undefined && total !== sum ? ` of ${total}` : ''}):`);
  const rows = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14);
  for (const [k, v] of rows) console.log(`   ${k}: ${v}${sum ? ` (${((100 * v) / sum).toFixed(1)}%)` : ''}`);
}

const allChars = fs.readdirSync(ROOT).filter((d) => fs.existsSync(path.join(ROOT, d, 'character.txt')));
console.log(`characters: ${allChars.length} -> ${allChars.join(', ')}`);

// ---------- pass 1: project-level scalars for every character ----------
console.log('\n=== project-level fields, all characters ===');
for (const c of allChars) {
  const p = loadCharacter(c);
  console.log(
    `${c}: version=${p.versionNumber} scale=${p.scale} shieldScale=${p.shieldScale} globalCanvasScale=${p.globalCanvasScale} off=(${p.globalCanvasOffsetX},${p.globalCanvasOffsetY},${p.globalCanvasOffsetZ}) rigs=${p.animationRigs?.length} anims=${p.animations?.length}`,
  );
}
const p0 = loadCharacter(allChars[0]!);
console.log(`project keys: ${keyset(p0).join(', ')}`);

// ---------- pass 2: deep dive on selected characters ----------
const focus = process.argv[2] ? [process.argv[2]] : ['Ari', 'Granite', 'Kaien'];
const UE_DEG = Math.PI / 180;
function quatFromEuler(tilt: number, roll: number, spin: number) {
  const h = (d: number) => (d * UE_DEG) / 2;
  const qx = { x: Math.sin(h(tilt)), y: 0, z: 0, w: Math.cos(h(tilt)) };
  const qy = { x: 0, y: Math.sin(h(roll)), z: 0, w: Math.cos(h(roll)) };
  const qz = { x: 0, y: 0, z: Math.sin(h(spin)), w: Math.cos(h(spin)) };
  const mul = (a: any, b: any) => ({
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.x * 0 + a.z * b.w - a.y * b.x,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  });
  // proper hamilton product qz*qy*qx
  const mulP = (a: any, b: any) => ({
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  });
  const q = mulP(mulP(qz, qy), qx);
  const n = Math.hypot(q.x, q.y, q.z, q.w) || 1;
  return { x: q.x / n, y: q.y / n, z: q.z / n, w: q.w / n };
}
function quatAngle(a: any, b: any): number {
  const d = Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w);
  return (2 * Math.acos(Math.min(1, d))) / UE_DEG;
}

for (const c of focus) {
  const p = loadCharacter(c);
  console.log(`\n########## ${c} ##########`);
  const rigs: Any[] = p.animationRigs ?? [];
  console.log(`rigs: ${rigs.map((r: Any) => `${r.name}(${r.uniqueId}) bones=${r.bones?.length} layers=${r.animationRigLayers?.length}`).join(' | ')}`);
  const rig = rigs[0];
  if (!rig) continue;

  // full field dumps (first instance of each shape)
  console.log(`\n-- field shapes (${c}) --`);
  console.log(`bone keys: ${keyset(rig.bones[0]).join(', ')}`);
  console.log(`bindTransform keys: ${keyset(rig.bindTransformList[0]).join(', ')}`);
  const layer: Any = rig.animationRigLayers[0];
  console.log(`layer keys: ${keyset(layer).join(', ')}`);
  console.log(`layerConfig keys: ${keyset(layer.configurationList[0]).join(', ')}`);
  const anim0: Any = p.animations[0];
  console.log(`animation keys: ${keyset(anim0).join(', ')}`);
  const tl0 = anim0.animationTimelines?.[0];
  console.log(`timeline keys: ${tl0 ? keyset(tl0).join(', ') : 'none'}`);
  if (tl0) console.log(`timeline[0] json: ${JSON.stringify(tl0).slice(0, 600)}`);
  const kv = anim0.animationRigKeyframesDict_values?.[0];
  if (kv) console.log(`rigKeyValue keys: ${keyset(kv).join(', ')} json=${JSON.stringify({ ...kv, contentList: undefined }).slice(0, 300)}`);
  const content = kv?.contentList?.[0];
  if (content) {
    console.log(`content keys: ${keyset(content).join(', ')}`);
    if (content.layerFrameDatas?.[0]) console.log(`layerFrameData keys: ${keyset(content.layerFrameDatas[0]).join(', ')}`);
    if (content.layerFrameDatas?.[0]) console.log(`layerFrameData[0] json: ${JSON.stringify(content.layerFrameDatas[0])}`);
  }

  // multi-rig / contentList mapping
  console.log(`\n-- contentList / timelineIds mapping (${c}) --`);
  let contentLens: number[] = [];
  let dupFrames = 0;
  let totalKeys = 0;
  const rigIdSeen = new Map<string, number>();
  for (const a of p.animations as Any[]) {
    const keys: number[] = a.animationRigKeyframesDict_keys ?? [];
    const tids: number[] = a.animationRigKeyframesDict_timelineIds ?? [];
    const vals: Any[] = a.animationRigKeyframesDict_values ?? [];
    totalKeys += keys.length;
    const seen = new Set<number>();
    for (let i = 0; i < keys.length; i++) {
      if (seen.has(keys[i])) dupFrames++;
      seen.add(keys[i]);
      contentLens.push(vals[i]?.contentList?.length ?? 0);
      for (const cl of vals[i]?.contentList ?? []) {
        const rid = cl.animationRigUniqueId ?? '?';
        rigIdSeen.set(rid, (rigIdSeen.get(rid) ?? 0) + 1);
      }
    }
  }
  console.log(`keyframes total=${totalKeys} duplicateFrameEntries=${dupFrames}`);
  const lensH = hist(contentLens, String);
  console.log(`contentList length hist: ${[...lensH.entries()].sort((a, b) => Number(a[0]) - Number(b[0])).map(([k, v]) => `${k}x${v}`).join(' ')}`);
  console.log(`content.animationRigUniqueId seen: ${[...rigIdSeen.entries()].map(([k, v]) => `${k.slice(0, 18)}..=${v}`).join(' ')}`);
  console.log(`animationRigs[0].uniqueId=${rig.uniqueId} (does contentList[0] match? counted below)`);
  let firstMatches = 0, firstTotal = 0;
  for (const a of p.animations as Any[]) {
    const vals: Any[] = a.animationRigKeyframesDict_values ?? [];
    for (const v of vals) {
      const c0 = v.contentList?.[0];
      if (!c0) continue;
      firstTotal++;
      if (c0.animationRigUniqueId === rig.uniqueId) firstMatches++;
    }
  }
  console.log(`contentList[0].animationRigUniqueId === rigs[0].uniqueId: ${firstMatches}/${firstTotal}`);

  // layerFrameDatas states
  const fdStates: string[] = [];
  const rotModes: string[] = [];
  const fdEnabled: string[] = [];
  const extraFdKeys = new Set<string>();
  for (const a of p.animations as Any[]) {
    for (const v of (a.animationRigKeyframesDict_values ?? []) as Any[]) {
      for (const cl of v.contentList ?? []) {
        for (const fd of cl.layerFrameDatas ?? []) {
          fdStates.push(fd.layerConfigState ?? '?');
          rotModes.push(fd.layerRotationMode ?? '?');
          fdEnabled.push(String(fd.enabled));
          for (const k of keyset(fd)) if (!['enabled', 'layerUniqueId', 'layerConfigState', 'layerRotationMode', 'activeConfigUniqueId'].includes(k)) extraFdKeys.add(k);
        }
      }
    }
  }
  printHist('layerConfigState', hist(fdStates, (s) => s));
  printHist('layerRotationMode', hist(rotModes, (s) => s));
  printHist('layerFrameData.enabled', hist(fdEnabled, (s) => s));
  if (extraFdKeys.size) console.log(`EXTRA layerFrameData keys we ignore: ${[...extraFdKeys].join(', ')}`);

  // override canvas values
  let ovScaleNon = 0, ovOffNon = 0, ovTotal = 0, tweenDis = 0;
  const ovScaleVals = new Map<string, number>();
  for (const a of p.animations as Any[]) {
    for (const v of (a.animationRigKeyframesDict_values ?? []) as Any[]) {
      ovTotal++;
      if (v.overrideCanvasScale !== 0 && v.overrideCanvasScale !== 1) { ovScaleNon++; ovScaleVals.set(String(v.overrideCanvasScale), (ovScaleVals.get(String(v.overrideCanvasScale)) ?? 0) + 1); }
      if (v.overrideCanvasOffsetX || v.overrideCanvasOffsetY || v.overrideCanvasOffsetZ) ovOffNon++;
      if (v.tweenDisabled) tweenDis++;
    }
  }
  console.log(`overrideCanvas: scale non-identity ${ovScaleNon}/${ovTotal} values=${[...ovScaleVals.entries()].slice(0, 6).map(([k, v]) => `${k}x${v}`).join(' ')}; offset non-zero ${ovOffNon}/${ovTotal}; tweenDisabled ${tweenDis}/${ovTotal}`);

  // multi-config layers
  const multi = (rig.animationRigLayers as Any[]).filter((l) => (l.configurationList?.length ?? 0) > 1);
  console.log(`\n-- multi-config layers (${c}): ${multi.length}/${rig.animationRigLayers.length} --`);
  for (const l of multi.slice(0, 8)) {
    const cfgs = l.configurationList as Any[];
    console.log(`  ${l.name}: ${cfgs.length} configs -> ${cfgs.map((x) => `${x.name}#id${x.uniqueId}(b=${x.boneIndices?.join('/')},rot=${(x.boneRotations ?? []).map((r: number) => r.toFixed(0)).join(',')})`).join(' | ')}`);
  }

  // nearest-config hypothesis test, validated on SelectedConfig frames
  const boneById = new Map<number, Any>((rig.bones as Any[]).map((b) => [b.boneIndex, b]));
  const bindByBone = new Map<number, Any>((rig.bindTransformList as Any[]).map((b) => [b.boneIndex, b]));
  interface Trial { layerName: string; cfgCount: number; metric: string; correct: number; wrong: number; pickedNonZero: number; total: number }
  const trials = new Map<string, Trial>();
  const bump = (layerName: string, cfgCount: number, metric: string, ok: boolean, nonZero: boolean) => {
    const k = `${metric}`;
    let t = trials.get(k);
    if (!t) { t = { layerName, cfgCount, metric: k, correct: 0, wrong: 0, pickedNonZero: 0, total: 0 }; trials.set(k, t); }
    t.total++;
    if (ok) t.correct++; else t.wrong++;
    if (nonZero) t.pickedNonZero++;
  };
  for (const a of p.animations as Any[]) {
    const vals: Any[] = a.animationRigKeyframesDict_values ?? [];
    for (const v of vals) {
      for (const cl of v.contentList ?? []) {
        if (cl.animationRigUniqueId !== rig.uniqueId) continue;
        const poseByBone = new Map<number, Any>((cl.boneTransformList ?? []).map((b: Any) => [b.boneIndex, b]));
        for (const fd of cl.layerFrameDatas ?? []) {
          const layer = (rig.animationRigLayers as Any[]).find((l) => l.uniqueId === fd.layerUniqueId);
          if (!layer) continue;
          const cfgs = layer.configurationList as Any[];
          if (!cfgs || cfgs.length < 2) continue;
          // candidate metrics
          const scores: number[] = [];
          const cfgQuatByBone: number[][] = [];
          for (const cfg of cfgs) {
            const bi = cfg.boneIndices?.[0];
            const pose = poseByBone.get(bi);
            if (!pose || typeof pose.rotationQuat !== 'object') { scores.push(Infinity); cfgQuatByBone.push([]); continue; }
            const cfgQ = quatFromEuler(cfg.boneTilts?.[0] ?? 0, cfg.boneRotations?.[0] ?? 0, cfg.boneSpins?.[0] ?? 0);
            const bind = bindByBone.get(bi);
            const bindQ = bind ? quatFromEuler(bind.tilt ?? 0, bind.rotation ?? 0, bind.spin ?? 0) : { x: 0, y: 0, z: 0, w: 1 };
            scores.push(quatAngle(pose.rotationQuat, cfgQ));
            cfgQuatByBone.push([cfgQ.x, cfgQ.y, cfgQ.z, cfgQ.w, bindQ.x, bindQ.y, bindQ.z, bindQ.w]);
          }
          const argmin = scores.indexOf(Math.min(...scores));
          const target = cfgs.findIndex((x) => x.uniqueId === fd.activeConfigUniqueId);
          const isSel = fd.layerConfigState === 'LAYERCONFIGSTATE_SelectedConfig';
          for (const metric of ['M1_poseVsCfg']) {
            if (target < 0) continue;
            bump(layer.name, cfgs.length, metric, argmin === target, argmin !== 0);
          }
        }
      }
    }
  }
  for (const t of [...trials.values()].sort((a, b) => b.total - a.total)) {
    console.log(`nearest-cfg ${t.metric}: matches SelectedConfig choice ${t.correct}/${t.total} (${((100 * t.correct) / Math.max(1, t.total)).toFixed(1)}%); argmin!=config0 on ${t.pickedNonZero}/${t.total}`);
  }

  // maxDepth stats
  let mdF: number[] = [], mdB: number[] = [], mdRatio: number[] = [];
  for (const l of rig.animationRigLayers as Any[]) {
    for (const cfg of l.configurationList as Any[]) {
      const f = cfg.maxDepthFront ?? 0, b = cfg.maxDepthBack ?? 0;
      mdF.push(f); mdB.push(b);
      const extent = Math.max(1, Math.abs(f) + Math.abs(b));
      mdRatio.push(extent);
    }
  }
  const q = (arr: number[], p: number) => arr.slice().sort((a, b) => a - b)[Math.floor(p * (arr.length - 1))] ?? 0;
  console.log(`maxDepthFront px: min=${Math.min(...mdF).toFixed(1)} p50=${q(mdF, 0.5).toFixed(1)} p95=${q(mdF, 0.95).toFixed(1)} max=${Math.max(...mdF).toFixed(1)} (canvas px; /255*value = per-pixel depth; 26/256 rig units per px)`);
  console.log(`maxDepthBack  px: min=${Math.min(...mdB).toFixed(1)} p50=${q(mdB, 0.5).toFixed(1)} p95=${q(mdB, 0.95).toFixed(1)} max=${Math.max(...mdB).toFixed(1)}`);
}

// ---------- pass 3: overrides + states across ALL characters ----------
console.log('\n=== per-character override/nearest stats, all characters ===');
for (const c of allChars) {
  const p = loadCharacter(c);
  const rig = p.animationRigs?.[0];
  if (!rig) continue;
  let states = new Map<string, number>();
  let ovNon = 0, ovTotal = 0, globalNon = 0;
  let multiCfgLayers = 0, nearestOnMulti = 0, selectedOnMulti = 0;
  let contentMax = 0;
  for (const a of p.animations as Any[]) {
    for (const v of (a.animationRigKeyframesDict_values ?? []) as Any[]) {
      ovTotal++;
      if ((v.overrideCanvasScale ?? 0) !== 0 && (v.overrideCanvasScale ?? 1) !== 1) ovNon++;
      if (v.overrideCanvasOffsetX || v.overrideCanvasOffsetY || v.overrideCanvasOffsetZ) ovNon;
      if (v.overrideCanvasOffsetX || v.overrideCanvasOffsetY || v.overrideCanvasOffsetZ) globalNon++;
      contentMax = Math.max(contentMax, v.contentList?.length ?? 0);
      for (const cl of v.contentList ?? []) {
        for (const fd of cl.layerFrameDatas ?? []) {
          states.set(fd.layerConfigState, (states.get(fd.layerConfigState) ?? 0) + 1);
          const layer = (rig.animationRigLayers as Any[]).find((l) => l.uniqueId === fd.layerUniqueId);
          const n = layer?.configurationList?.length ?? 0;
          if (n > 1) {
            if (fd.layerConfigState === 'LAYERCONFIGSTATE_NearestConfig') nearestOnMulti++;
            if (fd.layerConfigState === 'LAYERCONFIGSTATE_SelectedConfig') selectedOnMulti++;
          }
        }
      }
    }
  }
  multiCfgLayers = (rig.animationRigLayers as Any[]).filter((l) => (l.configurationList?.length ?? 0) > 1).length;
  const st = [...states.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k.replace('LAYERCONFIGSTATE_', '')}=${v}`).join(' ');
  console.log(`${c}: multiCfgLayers=${multiCfgLayers} framesOnMulti nearest=${nearestOnMulti} selected=${selectedOnMulti} | overrideNonId=${ovNon}/${ovTotal} offNonZero=${globalNon}/${ovTotal} | contentListMax=${contentMax} | ${st}`);
}
