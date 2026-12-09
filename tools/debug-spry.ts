import { readFileSync } from 'node:fs';
import { parseTextureIndexBinary } from '../packages/core/src/textureIndex';
import { buildFrameDraw } from '../packages/core/src/scene';

const dir = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters/Spry';
const doc = JSON.parse(readFileSync(`${dir}/character.txt`, 'utf8'));
const idx = await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`)));
const anim = doc.animations.find((a: any) => a.name === 'Idle') ?? doc.animations[0];
const draw = buildFrameDraw(doc, idx, anim, 0, {
  canvasSize: 26,
  side: 0,
  kind: 'albedo',
  restPose: true,
  tween: true,
  parentTip: false,
  canvasCenterX: 0,
  canvasCenterY: 0,
  extraRotationDeg: 0,
  depthScale: 1,
});
console.log('anim', anim.name, 'sprites', draw?.sprites.length, 'skipped', draw?.skipped);
console.log('layers', doc.animationRigs[0].animationRigLayers.length);
console.log(
  'layer ids',
  doc.animationRigs[0].animationRigLayers.map((l: any) => l.uniqueId).join(', '),
);
console.log(
  'sample keys',
  [...idx.byName.keys()].filter((k) => k.startsWith('Layer') || k.startsWith('AnimRig')).slice(0, 8),
);
