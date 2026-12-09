import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';

// Exhaustive best-translation search between the repo renderer output and the bake crop.
const oursPng = PNG.sync.read(readFileSync('C:/Users/rafal/AppData/Local/Temp/opencode/renderframe-idle0.png'));
const bake = PNG.sync.read(readFileSync('C:/Users/rafal/AppData/Local/Temp/opencode/Ari-Idle-0-nearest=cfg0-bake.png'));
const S = 2; // bake saved at zoom 2
const CELL = 256;
const ours: Array<[number, number]> = [];
const bakePx: Array<[number, number]> = [];
for (let y = 0; y < CELL; y++)
  for (let x = 0; x < CELL; x++) {
    if (oursPng.data[(y * CELL + x) * 4 + 3]! > 0) ours.push([x, y]);
    if (bake.data[(y * S * bake.width + x * S) * 4 + 3]! > 0) bakePx.push([x, y]);
  }
console.log('ours px', ours.length, 'bake px', bakePx.length);
const set = new Set(bakePx.map(([x, y]) => y * 512 + x));
let best = { dx: 0, dy: 0, n: -1 };
for (let dy = -128; dy <= 128; dy++) {
  for (let dx = -128; dx <= 128; dx++) {
    let n = 0;
    for (const [x, y] of ours) if (set.has((y - dy) * 512 + (x - dx))) n++;
    if (n > best.n) best = { dx, dy, n };
  }
}
console.log('best translation', best, 'overlap frac of ours', (best.n / ours.length).toFixed(3));
