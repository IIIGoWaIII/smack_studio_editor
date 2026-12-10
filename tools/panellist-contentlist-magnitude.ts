// Quantify: per multi-entry keyframe, how much do the contentList entries differ in
// authoritative fields (position x/y/z, quat, depthOffset, layer state)? And census
// tweenEnabled/tweenStepSize which our RigKeyContent type does not even declare.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
interface Any { [k: string]: any }
const PX = 256 / 26;

function boneKey(b: Any) {
  return `${b.boneIndex}|${+b.x.toFixed(4)},${+b.y.toFixed(4)},${+b.z.toFixed(4)}|${b.rotationQuat.x.toFixed(5)},${b.rotationQuat.y.toFixed(5)},${b.rotationQuat.z.toFixed(5)},${b.rotationQuat.w.toFixed(5)}|do${b.depthOffset}`;
}

let multiTotal = 0;
const deltaPx: number[] = [];
let maxDelta = { c: '', px: 0 };
let layerDiff = 0;
let enabledDiff = 0;
const tweenEnabledFalse = new Map<string, number>();
const stepSizes = new Map<number, number>();

for (const c of readdirSync(ROOT)) {
  const j: Any = JSON.parse(readFileSync(join(ROOT, c, 'character.txt'), 'utf8'));
  for (const a of j.animations ?? []) {
    for (const val of a.animationRigKeyframesDict_values ?? []) {
      const cl: Any[] = val.contentList ?? [];
      for (const ct of cl) {
        if (ct && ct.tweenEnabled === false) tweenEnabledFalse.set(c, (tweenEnabledFalse.get(c) ?? 0) + 1);
        if (ct && ct.tweenStepSize !== undefined) stepSizes.set(ct.tweenStepSize, (stepSizes.get(ct.tweenStepSize) ?? 0) + 1);
      }
      if (cl.length < 2) continue;
      multiTotal++;
      const e0 = cl[0];
      let worstPx = 0;
      for (let i = 1; i < cl.length; i++) {
        const e = cl[i];
        // bones aligned by boneIndex
        const byIdx = new Map((e.boneTransformList ?? []).map((b: Any) => [b.boneIndex, b]));
        for (const b of e0.boneTransformList ?? []) {
          const o = byIdx.get(b.boneIndex);
          if (!o) continue;
          const d = Math.max(Math.abs(b.x - o.x), Math.abs(b.y - o.y), Math.abs(b.z - o.z)) * PX;
          if (d > worstPx) worstPx = d;
          const qd = Math.max(
            Math.abs(b.rotationQuat.x - o.rotationQuat.x), Math.abs(b.rotationQuat.y - o.rotationQuat.y),
            Math.abs(b.rotationQuat.z - o.rotationQuat.z), Math.abs(b.rotationQuat.w - o.rotationQuat.w),
          );
          if (qd > 0.02) worstPx = Math.max(worstPx, qd * 50); // crude quat->px weight
        }
        if (JSON.stringify(e.layerFrameDatas) !== JSON.stringify(e0.layerFrameDatas)) {
          layerDiff++;
          // count enabled flips and config flips
          const l0 = new Map((e0.layerFrameDatas ?? []).map((f: Any) => [f.layerUniqueId, f]));
          for (const f of e.layerFrameDatas ?? []) {
            const p = l0.get(f.layerUniqueId);
            if (p && p.enabled !== f.enabled) enabledDiff++;
          }
        }
      }
      deltaPx.push(worstPx);
      if (worstPx > maxDelta.px) maxDelta = { c: `${c}/${a.name}`, px: worstPx };
    }
  }
}

deltaPx.sort((a, b) => a - b);
const pct = (p: number) => deltaPx[Math.floor(deltaPx.length * p)];
console.log(`multi-entry keyframes: ${multiTotal}`);
console.log(`pos delta entry0 vs others (px): p50=${pct(0.5).toFixed(2)} p90=${pct(0.9).toFixed(2)} p99=${pct(0.99).toFixed(2)} max=${deltaPx[deltaPx.length - 1]?.toFixed(2)} (${maxDelta.c})`);
console.log(`keyframes where ANY entry's layerFrameDatas differ from entry0: ${layerDiff} (enabled flips: ${enabledDiff})`);
console.log(`keyframes under 0.5px: ${deltaPx.filter((d) => d < 0.5).length} / ${multiTotal}`);
console.log(`keyframes over 2px: ${deltaPx.filter((d) => d > 2).length}`);
console.log(`\ntweenEnabled=false contents by char: ${[...tweenEnabledFalse.entries()].map(([c, n]) => `${c}:${n}`).join(' ') || 'none'}`);
console.log(`tweenStepSize values: ${[...stepSizes.entries()].map(([k, n]) => `${k}x${n}`).join(' ')}`);

// Kaien Up B 14-entry: what does entry 13 differ in?
const k: Any = JSON.parse(readFileSync(join(ROOT, 'Kaien', 'character.txt'), 'utf8'));
const ka = (k.animations ?? []).find((a: Any) => a.name === 'Up B');
const kv = (ka.animationRigKeyframesDict_values ?? []).find((x: Any) => (x.contentList ?? []).length === 14);
const e0 = kv.contentList[0], e13 = kv.contentList[13];
const byIdx = new Map((e13.boneTransformList ?? []).map((b: Any) => [b.boneIndex, b]));
for (const b of e0.boneTransformList ?? []) {
  const o = byIdx.get(b.boneIndex);
  if (!o) { console.log(`bone ${b.boneIndex} missing in entry13`); continue; }
  const dx = (b.x - o.x) * PX, dy = (b.y - o.y) * PX, dz = (b.z - o.z) * PX;
  const qq = Math.abs(b.rotationQuat.x - o.rotationQuat.x) + Math.abs(b.rotationQuat.y - o.rotationQuat.y) + Math.abs(b.rotationQuat.z - o.rotationQuat.z) + Math.abs(b.rotationQuat.w - o.rotationQuat.w);
  if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01 || qq > 0.001) {
    console.log(`Kaien UpB e0-vs-13 bone ${b.boneIndex}: d=(${dx.toFixed(2)},${dy.toFixed(2)},${dz.toFixed(2)})px quatdiff=${qq.toFixed(4)}`);
  }
}
console.log(`Kaien UpB e13 layerFrameDatas identical to e0: ${JSON.stringify(e13.layerFrameDatas) === JSON.stringify(e0.layerFrameDatas)}`);
