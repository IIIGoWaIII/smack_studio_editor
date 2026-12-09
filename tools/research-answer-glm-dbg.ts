import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';

const dir = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters/Ari';
const raw = await parseTextureIndexBinary(new Uint8Array(readFileSync(dir + '/texturesDataBinary.txt')));
console.log('yFromBottom', raw.yFromBottom, 'entries', raw.entries.length);
const idx = toTopLeftOrigin(raw, [4096, 4096]);
const e = idx.byName.get('Baked_Animation_0_0')!;
console.log('baked entry', JSON.stringify(e));
const png = PNG.sync.read(readFileSync(dir + '/atlas' + e.atlasIndex + '.png'));
let n = 0; let x0 = 256, y0 = 256, x1 = -1, y1 = -1;
for (let y = 0; y < e.h; y++)
  for (let x = 0; x < e.w; x++) {
    const a = png.data[((e.y + y) * png.width + (e.x + x)) * 4 + 3]!;
    if (a > 8) { n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
console.log('opaque px', n, 'bbox', x0, y0, x1, y1, 'dims', e.w + 'x' + e.h);
const e2 = raw.byName.get('Baked_Animation_0_0')!;
console.log('raw entry', JSON.stringify(e2));
const yy = 4096 - e2.y - e2.h;
let n2 = 0; let bx0 = 256, by0 = 256, bx1 = -1, by1 = -1;
for (let y = 0; y < e2.h; y++)
  for (let x = 0; x < e2.w; x++) {
    const a = png.data[((yy + y) * png.width + (e2.x + x)) * 4 + 3]!;
    if (a > 8) { n2++; if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
  }
console.log('flipped opaque px', n2, 'bbox', bx0, by0, bx1, by1);
// what does the bake look like near raw y?
for (const cand of [e2.y, yy]) {
  let m = 0;
  for (let y = 0; y < 256; y++)
    for (let x = 0; x < 256; x++) {
      if (cand + y >= png.height) continue;
      const a = png.data[((cand + y) * png.width + (e2.x + x)) * 4 + 3]!;
      if (a > 8) m++;
    }
  console.log('at y=', cand, 'opaque', m);
}
