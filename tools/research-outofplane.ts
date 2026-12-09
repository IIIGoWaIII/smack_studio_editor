// Throwaway research tool: count bone transforms with an out-of-plane quaternion component.
// The rig stores rotations as quaternions in UE axes; after rig.ts:toRenderQuat the render-space
// X and Z components are the tilt/spin (out-of-plane) part. We keep only the in-plane angle.
import { readFileSync, readdirSync } from 'node:fs';
const base = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
let total = 0, opl = 0, strong = 0;
const rows: string[] = [];
for (const n of readdirSync(base)) {
  const f = `${base}/${n}/character.txt`;
  try { readFileSync(f); } catch { continue; }
  const d = JSON.parse(readFileSync(f, 'utf8')) as any;
  let t = 0, o = 0, s = 0;
  for (const a of d.animations ?? []) for (const v of a.animationRigKeyframesDict_values ?? []) for (const c of v.contentList ?? []) for (const b of c.boneTransformList ?? []) {
    const q = b.rotationQuat; if (!q) continue;
    t++;
    const aop = 2 * Math.sqrt(q.x * q.x + q.z * q.z);
    if (aop > 0.05) { o++; if (aop > 0.5) s++; }
  }
  rows.push(`${n}: ${t} transforms, out>0.05rad ${(100 * o / t).toFixed(1)}%, out>0.5rad ${(100 * s / t).toFixed(1)}%`);
  total += t; opl += o; strong += s;
}
console.log(`corpus: ${total} transforms, out>0.05 ${opl} (${(100 * opl / total).toFixed(1)}%), out>0.5 ${strong} (${(100 * strong / total).toFixed(1)}%)`);
console.log(rows.join('\n'));
