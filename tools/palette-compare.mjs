// Compare character-pixel colour statistics between a screenshot/render and a reference.
// usage: node tools/palette-compare.mjs <file> <label> [bgHex]
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';

function load(file) {
  return PNG.sync.read(readFileSync(file));
}

function isChar(r, g, b, a, bg) {
  if (a < 16) return false;
  const d = Math.abs(r - bg[0]) + Math.abs(g - bg[1]) + Math.abs(b - bg[2]);
  return d > 28;
}

function stats(file, label, bgHex) {
  const p = load(file);
  // background colour is taken from the top-left corner unless one is given explicitly:
  // the viewport clear colour goes through the render pipeline, so it is not 0x11161d on screen
  const bg = bgHex
    ? [1, 3, 5].map((i) => parseInt(bgHex.slice(i - 1, i + 2), 16))
    : [p.data[0], p.data[1], p.data[2]];
  console.log(label.padEnd(14), 'bg', bg.join(','));
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  let x0 = 1e9;
  let y0 = 1e9;
  let x1 = -1;
  let y1 = -1;
  const lum = [];
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) {
      const i = (y * p.width + x) * 4;
      const R = p.data[i];
      const G = p.data[i + 1];
      const B = p.data[i + 2];
      const A = p.data[i + 3];
      if (!isChar(R, G, B, A, bg)) continue;
      r += R;
      g += G;
      b += B;
      n++;
      lum.push(0.2126 * R + 0.7152 * G + 0.0722 * B);
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  lum.sort((a, c) => a - c);
  const pct = (q) => Math.round(lum[Math.min(lum.length - 1, Math.floor(lum.length * q))]);
  console.log(
    label.padEnd(14),
    'n', String(n).padStart(6),
    'mean', [Math.round(r / n), Math.round(g / n), Math.round(b / n)].join(','),
    'lum p10/p50/p90', [pct(0.1), pct(0.5), pct(0.9)].join('/'),
    'bbox', [x0, y0, x1, y1].join(','),
  );
}

const [file, label, bg] = process.argv.slice(2);
stats(file, label ?? 'file', bg);
