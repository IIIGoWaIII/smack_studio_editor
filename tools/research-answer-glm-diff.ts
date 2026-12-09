import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const a = PNG.sync.read(readFileSync('C:/Users/rafal/AppData/Local/Temp/opencode/Ari-Idle-0-nearest=cfg0-ours.png'));
const b = PNG.sync.read(readFileSync('C:/Users/rafal/AppData/Local/Temp/opencode/renderframe-idle0.png'));
console.log('sizes', a.width + 'x' + a.height, b.width + 'x' + b.height);
const S = 2; // mine was saved at zoom 2
const W = a.width / S, H = a.height / S;
let diff = 0, onlyA = 0, onlyB = 0, agree = 0;
for (let y = 0; y < H; y++)
  for (let x = 0; x < W; x++) {
    const ia = (y * S * a.width + x * S) * 4;
    const ib = (y * b.width + x) * 4;
    const oa = a.data[ia + 3]! > 0, ob = b.data[ib + 3]! > 0;
    if (oa && ob) {
      if (a.data[ia] === b.data[ib] && a.data[ia + 1] === b.data[ib + 1] && a.data[ia + 2] === b.data[ib + 2]) agree++;
      else diff++;
    } else if (oa) onlyA++;
    else if (ob) onlyB++;
  }
console.log({ agree, diff, onlyA, onlyB });

// Also: where is the content in each? bbox comparison
function bbox(png: PNG, step: number) {
  let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  for (let y = 0; y < png.height; y += step)
    for (let x = 0; x < png.width; x += step)
      if (png.data[(y * png.width + x) * 4 + 3]! > 0) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  return { x0, y0, x1, y1 };
}
console.log('mine  ', bbox(a, 1));
console.log('repo  ', bbox(b, 1));
