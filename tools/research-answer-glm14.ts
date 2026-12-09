// Bind convention check: our rest render vs the game's preview.png for Katsuro, and
// root-motion census (posed root vs bind root) for Ari Idle@0 and Katsuro Walk@99.
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';
import { computeSkeleton, transformToPose } from '../packages/core/src/rig';

const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';

function asciiOf(png: PNG, step: number, maxW = 110): string[] {
  const rows: string[] = [];
  for (let y = 0; y < png.height; y += step) {
    let line = '';
    for (let x = 0; x < png.width; x += step) {
      let on = 0;
      for (let dy = 0; dy < step; dy++)
        for (let dx = 0; dx < step; dx++) {
          const px = x + dx, py = y + dy;
          if (px >= png.width || py >= png.height) continue;
          const a = png.data[(py * png.width + px) * 4 + 3]!;
          const l = png.data[(py * png.width + px) * 4]! + png.data[(py * png.width + px) * 4 + 1]! + png.data[(py * png.width + px) * 4 + 2]!;
          if (a > 8 && l < 700) on++; // dark, opaque content
        }
      line += on > 0 ? '#' : ' ';
      if (line.length >= maxW) break;
    }
    rows.push(line.replace(/\s+$/, ''));
  }
  return rows;
}

const dir = `${root}/Katsuro`;
const preview = PNG.sync.read(fs.readFileSync(path.join(dir, 'preview.png')));
console.log(`Katsuro preview.png ${preview.width}x${preview.height}`);
const rowsP = asciiOf(preview, 8);
for (const r of rowsP) if (r.trim()) console.log(r);

// root motion
for (const [c, animName, frame] of [['Ari', 'Idle', 0] as const, ['Katsuro', 'Walk', 99] as const, ['Katsuro', 'Idle', 0] as const]) {
  const doc = JSON.parse(fs.readFileSync(`${root}/${c}/character.txt`, 'utf8')) as any;
  const rig = doc.animationRigs[0];
  const bindSkel = computeSkeleton(rig, rig.bindTransformList.map(transformToPose), { parentTip: false });
  const a = doc.animations.find((x: any) => x.name === animName);
  const keys: number[] = a.animationRigKeyframesDict_keys;
  const values: any[] = a.animationRigKeyframesDict_values;
  let i = 0;
  for (let k = 0; k < keys.length; k++) if (keys[k] <= frame) i = k;
  const posed = computeSkeleton(rig, values[i].contentList[0].boneTransformList.map(transformToPose), { parentTip: false });
  const rootBind = bindSkel.get(0)!;
  const rootPose = posed.get(0)!;
  console.log(`${c} ${animName}@${frame}: root bind=(${rootBind.world.x.toFixed(2)},${rootBind.world.y.toFixed(2)}) posed=(${rootPose.world.x.toFixed(2)},${rootPose.world.y.toFixed(2)})`);
}
