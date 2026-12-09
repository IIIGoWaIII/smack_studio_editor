import { readFileSync } from 'node:fs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';
import { buildFrameDraw } from '../packages/core/src/scene';
const dir = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters/Spry';
const doc = JSON.parse(readFileSync(`${dir}/character.txt`, 'utf8'));
const idx = toTopLeftOrigin(await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`))), [4096, 4096, 4096, 4096]);
const draw = buildFrameDraw(doc, idx, doc.animations[0], 0, { canvasSize: 26, side: 0, kind: 'albedo', restPose: false, tween: true, parentTip: false, canvasCenterX: 0, canvasCenterY: 0, extraRotationDeg: 0, depthScale: 1, measure: () => ({ x0: 0, y0: 0, x1: 255, y1: 255 }) });
for (const s of draw!.sprites) if (Math.abs(s.centerX) > 60 || Math.abs(s.centerY) > 60) console.log('OUTLIER', s.layerId, 'center', s.centerX.toFixed(1), s.centerY.toFixed(1), 'pivot', s.pivotX.toFixed(1), s.pivotY.toFixed(1), 'tex', s.texture.x, s.texture.y, 'size', s.width.toFixed(1), s.height.toFixed(1));
console.log('sprites', draw!.sprites.length);
