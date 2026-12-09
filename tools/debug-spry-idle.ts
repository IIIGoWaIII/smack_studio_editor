import { readFileSync } from 'node:fs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';
import { buildFrameDraw } from '../packages/core/src/scene';

const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
for (const name of ['Spry', 'Katsuro', 'Ari']) {
  const dir = `${root}/${name}`;
  const doc = JSON.parse(readFileSync(`${dir}/character.txt`, 'utf8'));
  const raw = await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`)));
  const idx = toTopLeftOrigin(raw, [4096, 4096, 4096, 4096]);
  const anim = doc.animations.find((a: any) => a.name === 'Idle') ?? doc.animations[0];
  const measure = () => ({ x0: 0, y0: 0, x1: 255, y1: 255 });
  const draw = buildFrameDraw(doc, idx, anim, 0, {
    canvasSize: 26,
    side: 0,
    kind: 'albedo',
    restPose: false,
    tween: true,
    parentTip: false,
    canvasCenterX: 0,
    canvasCenterY: 0,
    extraRotationDeg: 0,
    depthScale: 1,
    measure,
  });
  if (!draw) {
    console.log(name, 'no draw');
    continue;
  }
  const xs = draw.sprites.map((s) => s.centerX);
  const ys = draw.sprites.map((s) => s.centerY);
  console.log(
    name.padEnd(8),
    'sprites',
    draw.sprites.length,
    'x',
    Math.min(...xs).toFixed(1),
    Math.max(...xs).toFixed(1),
    'y',
    Math.min(...ys).toFixed(1),
    Math.max(...ys).toFixed(1),
    'first keyframes',
    anim.animationRigKeyframesDict_keys.slice(0, 4),
  );
}
