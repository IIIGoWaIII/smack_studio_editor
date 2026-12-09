// Locate a staticSprite in the source sheet by 4x4 colour signature, then report RMS.
// Usage: npx tsx tools/sheet-locate.ts <character dir> <sheet.png> [n]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { readBinaryIndex } from './textureIndexRaw';

const [dir, sheetName, nArg] = process.argv.slice(2) as [string, string, string];
const n = Number(nArg ?? 4);
const sheet = PNG.sync.read(readFileSync(join(dir, 'Spritesheets', sheetName)));
const atlas = PNG.sync.read(readFileSync(join(dir, 'atlas0.png')));
const entries = readBinaryIndex(readFileSync(join(dir, 'texturesDataBinary.txt'))).entries;
const list = entries.filter((e) => /^staticSprite/.test(e.name) && e.atlasIndex === 0);
const step = Math.max(1, Math.floor(list.length / n));
const probe = list.filter((_, i) => i % step === 0).slice(0, n);

function sig(img: PNG, x: number, y: number, w: number, h: number): number[] {
  const out: number[] = [];
  for (let gy = 0; gy < 4; gy++)
    for (let gx = 0; gx < 4; gx++) {
      let r = 0, g = 0, b = 0, a = 0, c = 0;
      for (let yy = Math.floor((gy * h) / 4); yy < Math.floor(((gy + 1) * h) / 4); yy++)
        for (let xx = Math.floor((gx * w) / 4); xx < Math.floor(((gx + 1) * w) / 4); xx++) {
          const p = ((y + yy) * img.width + x + xx) * 4;
          r += img.data[p]!;
          g += img.data[p + 1]!;
          b += img.data[p + 2]!;
          a += img.data[p + 3]!;
          c++;
        }
      out.push(r / c, g / c, b / c, a / c);
    }
  return out;
}

for (const e of probe) {
  const y = 4096 - e.y - e.h;
  const target = sig(atlas, e.x, y, e.w, e.h);
  let best = { x: 0, y: 0, err: Infinity };
  for (let sy = 0; sy + e.h <= sheet.height; sy++)
    for (let sx = 0; sx + e.w <= sheet.width; sx++) {
      const s = sig(sheet, sx, sy, e.w, e.h);
      let err = 0;
      for (let i = 0; i < s.length; i++) err += (s[i]! - target[i]!) ** 2;
      if (err < best.err) best = { x: sx, y: sy, err };
    }
  let diff = 0;
  let cmp = 0;
  for (let yy = 0; yy < e.h; yy++)
    for (let xx = 0; xx < e.w; xx++) {
      const a = ((y + yy) * atlas.width + e.x + xx) * 4;
      const b = ((best.y + yy) * sheet.width + best.x + xx) * 4;
      cmp++;
      if (atlas.data[a + 3]! > 8 && Math.abs(atlas.data[a]! - sheet.data[b]!) < 12 && Math.abs(atlas.data[a + 1]! - sheet.data[b + 1]!) < 12 && Math.abs(atlas.data[a + 2]! - sheet.data[b + 2]!) < 12) diff++;
    }
  console.log(
    `${e.name} ${e.w}x${e.h} -> best sheet pos (${best.x},${best.y}) rms=${Math.sqrt(best.err / 16).toFixed(1)} rgbMatchOnOpaque=${(diff / cmp * 100).toFixed(1)}%`,
  );
}
