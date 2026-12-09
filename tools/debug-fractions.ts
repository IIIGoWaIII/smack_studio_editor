import { readFileSync } from 'node:fs';
const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
for (const name of ['Spry', 'Katsuro', 'Ari']) {
  const doc = JSON.parse(readFileSync(`${root}/${name}/character.txt`, 'utf8'));
  const rig = doc.animationRigs[0];
  for (const l of rig.animationRigLayers) {
    for (const c of l.configurationList) {
      const fx = c.boneCenterOfRotationFractionXs?.[0];
      const fy = c.boneCenterOfRotationFractionYs?.[0];
      if (!(fx >= 0 && fx <= 1 && fy >= 0 && fy <= 1)) console.log(name, l.uniqueId, c.name, 'fx', fx, 'fy', fy);
    }
  }
}
