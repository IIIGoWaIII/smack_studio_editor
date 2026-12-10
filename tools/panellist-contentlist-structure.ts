// Structure probe: compare each entry index against entry 1 (and entry 0) using only
// authoritative fields (pos, rotationQuat, depthOffset, layer enabled/config). If
// entries 1..N are one real pose and entry 0 another, we must know which the game draws.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
interface Any { [k: string]: any }
const PX = 256 / 26;

function realDelta(a: Any, b: Any): { pos: number; quat: number; enabled: number; cfg: number } {
  const byIdx = new Map((b.boneTransformList ?? []).map((x: Any) => [x.boneIndex, x]));
  let pos = 0, quat = 0;
  for (const t of a.boneTransformList ?? []) {
    const o = byIdx.get(t.boneIndex);
    if (!o) continue;
    pos = Math.max(pos, Math.abs(t.x - o.x) * PX, Math.abs(t.y - o.y) * PX, Math.abs(t.z - o.z) * PX);
    quat = Math.max(quat,
      Math.abs(t.rotationQuat.x - o.rotationQuat.x), Math.abs(t.rotationQuat.y - o.rotationQuat.y),
      Math.abs(t.rotationQuat.z - o.rotationQuat.z), Math.abs(t.rotationQuat.w - o.rotationQuat.w));
  }
  const lb = new Map((b.layerFrameDatas ?? []).map((f: Any) => [f.layerUniqueId, f]));
  let enabled = 0, cfg = 0;
  for (const f of a.layerFrameDatas ?? []) {
    const o = lb.get(f.layerUniqueId);
    if (!o) continue;
    if (f.enabled !== o.enabled) enabled++;
    if (f.activeConfigUniqueId !== o.activeConfigUniqueId) cfg++;
  }
  return { pos, quat, enabled, cfg };
}

// per (char, anim, frame, entryIdx): material difference flags
const stats = new Map<string, { n: number; posGt1: number; quatGt02: number; enabledGt0: number; cfgGt0: number }>();
const bump = (k: string, d: { pos: number; quat: number; enabled: number; cfg: number }) => {
  const s = stats.get(k) ?? { n: 0, posGt1: 0, quatGt02: 0, enabledGt0: 0, cfgGt0: 0 };
  s.n++;
  if (d.pos > 1) s.posGt1++;
  if (d.quat > 0.02) s.quatGt02++;
  if (d.enabled > 0) s.enabledGt0++;
  if (d.cfg > 0) s.cfgGt0++;
  stats.set(k, s);
};

for (const c of readdirSync(ROOT)) {
  const j: Any = JSON.parse(readFileSync(join(ROOT, c, 'character.txt'), 'utf8'));
  for (const a of j.animations ?? []) {
    for (const val of a.animationRigKeyframesDict_values ?? []) {
      const cl: Any[] = (val.contentList ?? []).filter(Boolean);
      if (cl.length < 2) continue;
      for (let i = 1; i < cl.length; i++) {
        bump(`${c}#${i}`, realDelta(cl[0]!, cl[i]!));
      }
      // entry1 vs entry2 (are the tail entries mutually identical?)
      if (cl.length >= 3) bump(`${c}#1v2`, realDelta(cl[1]!, cl[2]!));
      if (cl.length >= 3) bump(`${c}#1vLast`, realDelta(cl[1]!, cl[cl.length - 1]!));
    }
  }
}

console.log('key (char#entryIdx, vs entry0 unless noted): n, pos>1px, quat>0.02, enabledDiff, cfgDiff');
for (const [k, s] of [...stats.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
  console.log(`  ${k}: n=${s.n} pos>${s.posGt1} quat>${s.quatGt02} enabled>${s.enabledGt0} cfg>${s.cfgGt0}`);
}
