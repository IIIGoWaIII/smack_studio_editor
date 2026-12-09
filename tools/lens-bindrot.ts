// Inspect bindRotationMatrices values and sample sprite keyframe content.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
const ROOT = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
const chars = readdirSync(ROOT).filter((d) => existsSync(join(ROOT, d, 'character.txt')));

const counts: Record<string, number> = {};
let samples = 0;
const perChar: Record<string, { total: number; nonIdentity: number; ranges: Record<string, [number, number]> }> = {};
for (const c of chars) {
  const doc = JSON.parse(readFileSync(join(ROOT, c, 'character.txt'), 'utf8'));
  const st = perChar[c] = { total: 0, nonIdentity: 0, ranges: {} };
  const bump = (k: string, v: number) => {
    st.ranges[k] ??= [Infinity, -Infinity];
    st.ranges[k][0] = Math.min(st.ranges[k][0], v);
    st.ranges[k][1] = Math.max(st.ranges[k][1], v);
  };
  for (const rig of doc.animationRigs ?? []) {
    for (const layer of rig.animationRigLayers ?? []) {
      for (const cfg of layer.configurationList ?? []) {
        (cfg.bindRotationMatrices ?? []).forEach((m: any, i: number) => {
          st.total++;
          const ident = m.wPlane === 1 && !m.xPlane && !m.yPlane && !m.zPlane;
          if (!ident) st.nonIdentity++;
          for (const k of ['wPlane', 'xPlane', 'yPlane', 'zPlane']) {
            const v = m[k];
            if (typeof v === 'number') bump(k, v);
            else counts[`${k}:${v === null ? 'null' : typeof v}`] = (counts[`${k}:${v === null ? 'null' : typeof v}`] ?? 0) + 1;
          }
          if (samples < 6 && (m.xPlane || m.yPlane || m.zPlane)) {
            samples++;
            console.log(`sample ${c} cfg="${cfg.name}" bone=${cfg.boneIndices?.[i]} matrix=`, JSON.stringify(m));
          }
        });
      }
    }
  }
  console.log(`${c}: bindRotationMatrices total=${st.total} nonIdentity=${st.nonIdentity} ranges=`, JSON.stringify(st.ranges));
}
console.log('\nnull/type counts:', JSON.stringify(counts));
