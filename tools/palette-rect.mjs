// Character-only colour stats inside an explicit rect (avoids UI overlay contamination).
// usage: node tools/palette-rect.mjs <file> <label> <x> <y> <w> <h> [bgHex]
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const [file, label, xs, ys, ws, hs, bgHex] = process.argv.slice(2);
const p = PNG.sync.read(readFileSync(file));
const rx = Number(xs);
const ry = Number(ys);
const rw = Number(ws);
const rh = Number(hs);
const bg = bgHex ? [1, 3, 5].map((i) => parseInt(bgHex.slice(i - 1, i + 2), 16)) : [p.data[0], p.data[1], p.data[2]];

let r = 0;
let g = 0;
let b = 0;
let n = 0;
let x0 = 1e9;
let y0 = 1e9;
let x1 = -1;
let y1 = -1;
const hist = new Map();
for (let y = ry; y < Math.min(p.height, ry + rh); y++) {
  for (let x = rx; x < Math.min(p.width, rx + rw); x++) {
    const i = (y * p.width + x) * 4;
    const R = p.data[i];
    const G = p.data[i + 1];
    const B = p.data[i + 2];
    if (p.data[i + 3] < 16) continue;
    const d = Math.abs(R - bg[0]) + Math.abs(G - bg[1]) + Math.abs(B - bg[2]);
    if (d <= 26) continue;
    r += R;
    g += G;
    b += B;
    n++;
    const key = `${R},${G},${B}`;
    hist.set(key, (hist.get(key) ?? 0) + 1);
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
}
const top = [...hist.entries()].sort((a, c) => c[1] - a[1]).slice(0, 6);
console.log(label.padEnd(14), 'n', n, 'mean', [Math.round(r / n), Math.round(g / n), Math.round(b / n)].join(','));
console.log('              bbox', [x0, y0, x1, y1].join(','), 'size', x1 - x0 + 1, y1 - y0 + 1);
console.log('              top colours', top.map(([k, v]) => `${k}(${v})`).join(' '));
