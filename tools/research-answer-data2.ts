// Throwaway research script #2: config rotation fields, tween fields, contentList multiplicity.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const inc = (m: Map<string, number>, k: string, n = 1) => m.set(k, (m.get(k) ?? 0) + n);
const top = (m: Map<string, number>, n = 12) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);

for (const folder of process.argv.slice(2)) {
  const doc = JSON.parse(readFileSync(join(folder, 'character.txt'), 'utf8')) as any;
  const name = folder.split(/[\\/]/).pop();
  console.log(`\n===== ${name} =====`);
  const rig: any = doc.animationRigs?.[0];
  // config rotation/tilt/spin distinctness
  for (const l of rig?.animationRigLayers ?? []) {
    const cs = l.configurationList ?? [];
    if (cs.length < 2) continue;
    const rs = new Set(cs.map((c: any) => JSON.stringify(c.boneRotations)));
    const ts = new Set(cs.map((c: any) => JSON.stringify(c.boneTilts)));
    const ss = new Set(cs.map((c: any) => JSON.stringify(c.boneSpins)));
    const sx = new Set(cs.map((c: any) => JSON.stringify(c.boneScaleXs)));
    const sy = new Set(cs.map((c: any) => JSON.stringify(c.boneScaleYs)));
    console.log(`layer ${l.uniqueId} configs=${cs.length} distinct{rot=${rs.size} tilt=${ts.size} spin=${ss.size} scaleX=${sx.size} scaleY=${sy.size}}`);
    for (const c of cs) console.log(`  cfg ${c.uniqueId} ${c.name}: rot=${JSON.stringify(c.boneRotations)} tilt=${JSON.stringify(c.boneTilts)} spin=${JSON.stringify(c.boneSpins)} maxD=${c.maxDepthFront}/${c.maxDepthBack} pivX=${JSON.stringify(c.boneCenterOfRotationFractionXs)} backX=${JSON.stringify(c.backSideBoneCenterOfRotationFractionXs)}`);
  }
  const tweenEnabled = new Map<string, number>(), tweenStep = new Map<string, number>();
  const lenByAnim: Array<[string, Map<string, number>]> = [];
  const contentShape = new Map<string, number>();
  let note = '';
  for (const a of doc.animations ?? []) {
    const lm = new Map<string, number>();
    const tids: number[] = a.animationRigKeyframesDict_timelineIds ?? [];
    const rigTls = (a.animationTimelines ?? []).filter((t: any) => t.timelineType === 'AnimationRig');
    for (const t of rigTls) for (const k of Object.keys(t)) inc(contentShape, `rigTL.${k}`);
    for (let i = 0; i < (a.animationRigKeyframesDict_values ?? []).length; i++) {
      const v = a.animationRigKeyframesDict_values[i];
      const list = v.contentList ?? [];
      inc(lm, String(list.length));
      for (let ci = 0; ci < list.length; ci++) {
        const c = list[ci];
        inc(tweenEnabled, `enabled=${c.tweenEnabled}`);
        inc(tweenStep, `step=${c.tweenStepSize}`);
      }
      if (list.length > 2 && !note) {
        const b0 = list[0]?.boneTransformList ?? [];
        const b1 = list[1]?.boneTransformList ?? [];
        note = `${a.name} len=${list.length} tid=${tids[i]} rigTLs=${rigTls.length}; contents: ` +
          list.slice(0, 6).map((c: any) => `[name=${c.animationRigName} rig=${c.animationRigUniqueId} bones=${c.boneTransformList?.length} fds=${c.layerFrameDatas?.length} tween=${c.tweenEnabled}/${c.tweenStepSize}]`).join(' ') +
          ` ; b0[0]=${JSON.stringify(b0[0])} ; b1[0]=${JSON.stringify(b1[0])}`;
      }
    }
    lenByAnim.push([a.name, lm]);
  }
  console.log('content.tweenEnabled:', JSON.stringify(top(tweenEnabled)));
  console.log('content.tweenStepSize:', JSON.stringify(top(tweenStep)));
  console.log('AnimationRig timeline keys:', JSON.stringify(top(contentShape)));
  console.log('multi-content example:', note);
  console.log('anim contentList distribution (top 8):', JSON.stringify(lenByAnim.slice(0, 8).map(([n, m]) => [n, top(m, 5)])));
  // global canvas / effect values across all timelines
  const vals = new Map<string, number>();
  for (const a of doc.animations ?? []) for (const t of a.animationTimelines ?? []) {
    for (const k of ['overrideGlobalCanvasSettings', 'effectGlowMultiplier', 'effectOpacity', 'effectScale', 'effectOffsetX', 'effectOffsetY', 'effectOffsetZ', 'isEffectLayer'])
      inc(vals, `${k}=${JSON.stringify(t[k])}`);
  }
  console.log('timeline canvas/effect values:', JSON.stringify(top(vals, 30)));
}
