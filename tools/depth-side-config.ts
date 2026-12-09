// Side-specific configuration: do back-side pivot fractions differ from front? does any
// keyframe carry a side/frontOrBack field? how many layers bind more than one bone?
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const root = process.argv[2] ?? 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
const chars = readdirSync(root, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(`${root}/${d.name}/character.txt`))
  .map((d) => d.name);
let cfgs = 0, backDiffers = 0, multiBone = 0, bones = 0, unbound = 0;
const multiExamples: string[] = [];
const keyNames = new Set<string>();
for (const c of chars) {
  const doc = JSON.parse(readFileSync(`${root}/${c}/character.txt`, 'utf8'));
  for (const rig of doc.animationRigs ?? [])
    for (const l of rig.animationRigLayers ?? [])
      for (const cfg of l.configurationList ?? []) {
        cfgs++;
        if (!cfg.boundState) unbound++;
        bones += cfg.boneIndices?.length ?? 0;
        if ((cfg.boneIndices?.length ?? 0) > 1) {
          multiBone++;
          if (multiExamples.length < 5) multiExamples.push(`${c}/${l.name} bones=${cfg.boneIndices.length}`);
        }
        const f = [...(cfg.boneCenterOfRotationFractionXs ?? []), ...(cfg.boneCenterOfRotationFractionYs ?? [])];
        const b = [...(cfg.backSideBoneCenterOfRotationFractionXs ?? []), ...(cfg.backSideBoneCenterOfRotationFractionYs ?? [])];
        if (f.length !== b.length || f.some((v, i) => Math.abs(v - b[i]!) > 1e-9)) backDiffers++;
      }
  for (const a of doc.animations ?? [])
    for (const v of a.animationRigKeyframesDict_values ?? []) {
      for (const k of Object.keys(v)) keyNames.add(k);
      for (const content of v.contentList ?? []) for (const k of Object.keys(content)) keyNames.add('content.' + k);
    }
}
console.log('configs', cfgs, 'unbound', unbound, 'avg bones/layer', +(bones / cfgs).toFixed(2), 'multiBone', multiBone);
console.log('back pivot differs from front:', backDiffers, `(${((backDiffers / cfgs) * 100).toFixed(1)}%)`);
console.log('multi examples', multiExamples.join('; '));
console.log('rig keyframe keys seen:', [...keyNames].join(','));
