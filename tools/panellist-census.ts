// Throwaway census for the research panellist: what do contentList entries reference,
// which fields exist in the JSON that we don't parse, and what values do they take.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
const chars = readdirSync(ROOT).filter((d) => {
  try { return readdirSync(join(ROOT, d)).includes('character.txt'); } catch { return false; }
});

interface Any { [k: string]: any }

const contentLen = new Map<string, number[]>(); // char -> contentList lengths
const rigIdsByChar = new Map<string, Set<string>>();
const contentRigRefs = new Map<string, Set<string>>(); // char -> rig ids referenced in contentList
const rotationModes = new Map<string, number>();
const configStates = new Map<string, number>();
const keyFields = new Map<string, number>(); // fields on RigKeyValue
const contentFields = new Map<string, number>(); // fields on RigKeyContent
const lfdFields = new Map<string, number>(); // fields on LayerFrameData
const overrideUsage = new Map<string, number>();
const timelineTypes = new Map<string, number>();
let multiContentChars = new Map<string, number>();

for (const c of chars) {
  const j: Any = JSON.parse(readFileSync(join(ROOT, c, 'character.txt'), 'utf8'));
  const rigs: Any[] = j.animationRigs ?? [];
  rigIdsByChar.set(c, new Set(rigs.map((r) => r.uniqueId)));
  contentRigRefs.set(c, new Set());
  const lens: number[] = [];
  let multi = 0;
  for (const r of rigs) {
    // per-rig layer names for context
  }
  for (const a of j.animations ?? []) {
    for (const t of a.animationTimelines ?? []) {
      timelineTypes.set(`${t.timelineType}`, (timelineTypes.get(`${t.timelineType}`) ?? 0) + 1);
    }
    const values: Any[] = a.animationRigKeyframesDict_values ?? [];
    for (const v of values) {
      for (const k of Object.keys(v)) keyFields.set(k, (keyFields.get(k) ?? 0) + 1);
      const cl: Any[] = v.contentList ?? [];
      lens.push(cl.length);
      if (cl.length > 1) multi++;
      for (const ct of cl) {
        if (!ct) continue;
        for (const k of Object.keys(ct)) contentFields.set(k, (contentFields.get(k) ?? 0) + 1);
        contentRigRefs.get(c)!.add(ct.animationRigUniqueId);
        for (const fd of ct.layerFrameDatas ?? []) {
          for (const k of Object.keys(fd)) lfdFields.set(k, (lfdFields.get(k) ?? 0) + 1);
          rotationModes.set(fd.layerRotationMode, (rotationModes.get(fd.layerRotationMode) ?? 0) + 1);
          configStates.set(fd.layerConfigState, (configStates.get(fd.layerConfigState) ?? 0) + 1);
        }
      }
      const hasOverride = v.overrideCanvasScale !== 1 || v.overrideCanvasOffsetX !== 0 || v.overrideCanvasOffsetY !== 0 || v.overrideCanvasOffsetZ !== 0;
      if (hasOverride) overrideUsage.set(c, (overrideUsage.get(c) ?? 0) + 1);
    }
  }
  contentLen.set(c, lens);
  multiContentChars.set(c, multi);
}

const dist = (arr: number[]) => {
  const m = new Map<number, number>();
  for (const v of arr) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([k, n]) => `${k}:${n}`).join(' ');
};

console.log('=== rigs per character ===');
for (const c of chars) {
  const rigs = rigIdsByChar.get(c)!;
  const refs = contentRigRefs.get(c)!;
  const missing = [...refs].filter((r) => !rigs.has(r));
  const lens = contentLen.get(c)!;
  const max = Math.max(...lens);
  console.log(
    `${c}: rigs=${rigs.size} contentMax=${max} multiEntries=${multiContentChars.get(c)} refsUnmatched=${missing.length} lens=[${dist(lens)}]`,
  );
}

console.log('\n=== contentList rig refs per char (ids vs rig names) ===');
for (const c of chars) {
  const j: Any = JSON.parse(readFileSync(join(ROOT, c, 'character.txt'), 'utf8'));
  const nameById = new Map((j.animationRigs ?? []).map((r: Any) => [r.uniqueId, r.name]));
  const refs = contentRigRefs.get(c)!;
  const names = [...refs].map((r) => `${nameById.get(r) ?? 'UNKNOWN-' + r}`);
  console.log(`${c}: ${names.join(' | ')}`);
}

console.log('\n=== layerRotationMode values ===');
for (const [k, n] of rotationModes) console.log(`  ${k}: ${n}`);
console.log('=== layerConfigState values ===');
for (const [k, n] of configStates) console.log(`  ${k}: ${n}`);
console.log('\n=== RigKeyValue fields (count) ===');
for (const [k, n] of keyFields) console.log(`  ${k}: ${n}`);
console.log('=== RigKeyContent fields ===');
for (const [k, n] of contentFields) console.log(`  ${k}: ${n}`);
console.log('=== LayerFrameData fields ===');
for (const [k, n] of lfdFields) console.log(`  ${k}: ${n}`);
console.log('\n=== keyframes with non-identity overrideCanvas ===');
for (const [c, n] of overrideUsage) console.log(`  ${c}: ${n}`);
console.log('\n=== timeline types ===');
for (const [k, n] of timelineTypes) console.log(`  ${k}: ${n}`);
