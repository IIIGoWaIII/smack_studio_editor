// Layer/bone cardinality per rig: how many layers bind each bone, and does any layer
// define a per-layer depth/pivot field beyond maxDepthFront/Back?
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const root = process.argv[2] ?? 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
const chars = readdirSync(root, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(`${root}/${d.name}/character.txt`))
  .map((d) => d.name);
let rigs = 0, shared = 0, layers = 0;
const samples: string[] = [];
for (const c of chars) {
  const doc = JSON.parse(readFileSync(`${root}/${c}/character.txt`, 'utf8'));
  for (const rig of doc.animationRigs ?? []) {
    rigs++;
    const byBone = new Map<number, string[]>();
    for (const l of rig.animationRigLayers ?? []) {
      layers++;
      const b = l.configurationList?.[0]?.boneIndices?.[0];
      byBone.set(b, [...(byBone.get(b) ?? []), l.name]);
    }
    for (const [b, ls] of byBone) if (ls.length > 1) { shared++; if (samples.length < 6) samples.push(`${c}: bone ${b} <- ${ls.join(' + ')}`); }
  }
}
console.log('rigs', rigs, 'layers', layers, 'bones carrying >1 layer', shared);
console.log(samples.join('\n'));
