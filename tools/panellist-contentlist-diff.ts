// Deep-dive: what differs between contentList entries within one keyframe value?
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
interface Any { [k: string]: any }

function load(c: string) {
  return JSON.parse(readFileSync(join(ROOT, c, 'character.txt'), 'utf8')) as Any;
}

function summarizePose(ct: Any) {
  return (ct.boneTransformList ?? [])
    .map((b: Any) => `${b.boneIndex}:${(+b.x).toFixed(3)},${(+b.y).toFixed(3)},${(+b.z).toFixed(3)} r${(+b.rotation).toFixed(1)} t${(+b.tilt).toFixed(1)} s${(+b.spin).toFixed(1)} do${b.depthOffset}`)
    .join(' ; ');
}

function summarizeLayers(ct: Any) {
  return (ct.layerFrameDatas ?? [])
    .map((f: Any) => `${f.layerUniqueId.slice(-6)}:${f.enabled ? 'on' : 'off'}:${f.layerConfigState.slice(-14)}:${f.activeConfigUniqueId}:${f.layerRotationMode.slice(-4)}`)
    .join(' | ');
}

const j = load('Buster');
const anim = (j.animations ?? []).find((a: Any) => a.name === 'Idle');
const v = (anim.animationRigKeyframesDict_values ?? []).find((x: Any) => (x.contentList ?? []).length > 1);
console.log(`Buster Idle: contentLen=${v.contentList.length}`);
const poses = v.contentList.map((ct: Any) => summarizePose(ct));
const layers = v.contentList.map((ct: Any) => summarizeLayers(ct));
for (let i = 0; i < poses.length; i++) {
  console.log(`\n--- entry ${i} (rig=${v.contentList[i].animationRigName}) ---`);
  console.log(`bones: ${poses[i].slice(0, 700)}`);
  console.log(`layers: ${layers[i].slice(0, 700)}`);
}

// how do entries relate? compare full JSON strings
const strs = v.contentList.map((ct: Any) => JSON.stringify(ct));
console.log(`\nidentical pairs: ${strs.map((s, i) => strs.findIndex((t) => t === s) === i ? 'uniq' : 'dup-of-' + strs.findIndex((t) => t === s)).join(', ')}`);

// Census: across Buster, how often does entry N differ from entry 0?
let diffCount = new Map<number, number>();
let total = 0;
for (const a of j.animations ?? []) {
  for (const val of a.animationRigKeyframesDict_values ?? []) {
    const cl: Any[] = val.contentList ?? [];
    if (cl.length < 2) continue;
    total++;
    for (let i = 1; i < cl.length; i++) {
      if (JSON.stringify(cl[i]) !== JSON.stringify(cl[0])) diffCount.set(i, (diffCount.get(i) ?? 0) + 1);
    }
  }
}
console.log(`\nBuster multi-entry values: ${total}; entries differing from entry0:`);
for (const [i, n] of [...diffCount.entries()].sort((x, y) => x[0] - y[0])) console.log(`  entry ${i}: ${n}`);

// Same census for Kaien's 14-entry case
const k = load('Kaien');
const ka = (k.animations ?? []).find((a: Any) => (a.animationRigKeyframesDict_values ?? []).some((x: Any) => (x.contentList ?? []).length === 14));
const kv = (ka.animationRigKeyframesDict_values ?? []).find((x: Any) => (x.contentList ?? []).length === 14);
console.log(`\nKaien anim "${ka.name}" frame with 14 entries:`);
const kposes = kv.contentList.map((ct: Any) => summarizePose(ct));
for (let i = 0; i < 3 && i < kposes.length; i++) console.log(`  entry${i}: ${kposes[i].slice(0, 300)}`);
console.log(`  entry13: ${kposes[13].slice(0, 300)}`);
const kstrs = kv.contentList.map((ct: Any) => JSON.stringify(ct));
console.log(`  identical map: ${kstrs.map((s, i) => kstrs.findIndex((t) => t === s)).join(',')}`);

// Where do these appear? count per animation for Kaien
const perAnim = new Map<string, Map<number, number>>();
for (const a of k.animations ?? []) {
  const m = new Map<number, number>();
  for (const val of a.animationRigKeyframesDict_values ?? []) {
    const len = (val.contentList ?? []).length;
    m.set(len, (m.get(len) ?? 0) + 1);
  }
  if ([...m.keys()].some((n) => n > 1)) perAnim.set(a.name, m);
}
console.log(`\nKaien animations with multi-entry contentLists:`);
for (const [n, m] of perAnim) console.log(`  ${n}: ${[...m.entries()].map(([k, v]) => `${k}x${v}`).join(' ')}`);
