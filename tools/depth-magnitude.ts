// Magnitude buckets for z and depthOffset: how many authored values are actually
// meaningful vs float dust, and the exact per-frame counts for one character.
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const root = process.argv[2] ?? 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
const chars = readdirSync(root, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(`${root}/${d.name}/character.txt`))
  .map((d) => d.name);
const zB = [0, 0, 0, 0, 0, 0]; // 0, <1e-6, <1e-3, <1e-2, <0.1, >=0.1
const dB = [0, 0, 0, 0, 0, 0];
let n = 0;
for (const c of chars) {
  const doc = JSON.parse(readFileSync(`${root}/${c}/character.txt`, 'utf8'));
  for (const a of doc.animations ?? [])
    for (const v of a.animationRigKeyframesDict_values ?? [])
      for (const content of v.contentList ?? [])
        for (const bt of content.boneTransformList ?? []) {
          n++;
          const z = Math.abs(bt.z), d = Math.abs(bt.depthOffset);
          zB[z === 0 ? 0 : z < 1e-6 ? 1 : z < 1e-3 ? 2 : z < 1e-2 ? 3 : z < 0.1 ? 4 : 5]!++;
          dB[d === 0 ? 0 : d < 1e-6 ? 1 : d < 1e-3 ? 2 : d < 1e-2 ? 3 : d < 0.1 ? 4 : 5]!++;
        }
}
const pct = (a: number[]) => a.map((v) => +((v / n) * 100).toFixed(2));
console.log('transforms', n);
console.log('|z| buckets  [0, <1e-6, <1e-3, <1e-2, <0.1, >=0.1]', pct(zB));
console.log('|d| buckets  [0, <1e-6, <1e-3, <1e-2, <0.1, >=0.1]', pct(dB));

const doc = JSON.parse(readFileSync('Ari-character_ref/character.txt', 'utf8'));
for (const animName of ['Idle', 'Walk', 'Down strong']) {
  const a = doc.animations.find((x: any) => x.name === animName);
  if (!a) continue;
  console.log(`\n${animName}: ${a.animationRigKeyframesDict_values.length} frames`);
  for (const v of a.animationRigKeyframesDict_values.slice(0, 4)) {
    const rows: string[] = [];
    for (const content of v.contentList)
      for (const bt of content.boneTransformList)
        rows.push(`${bt.boneIndex}:z=${bt.z.toFixed(3)}/d=${bt.depthOffset.toFixed(1)}`);
    console.log(' ', rows.join(' '));
  }
}
const txt = readFileSync('Ari-character_ref/character.txt', 'utf8');
console.log('\napplyScaleToChildren true occurrences:', (txt.match(/"applyScaleToChildren":true/g) ?? []).length);
console.log('applyScaleToChildren false occurrences:', (txt.match(/"applyScaleToChildren":false/g) ?? []).length);
