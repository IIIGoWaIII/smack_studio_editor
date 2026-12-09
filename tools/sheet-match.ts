// Prove the spritesheet -> atlas copy: find a staticSprite rect's pixels inside the
// source sheet PNG. Usage: npx tsx tools/sheet-match.ts <character dir> <sheet.png> [maxTests]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { readBinaryIndex } from './textureIndexRaw';

const [dir, sheetName, maxArg] = process.argv.slice(2) as [string, string, string];
const maxTests = Number(maxArg ?? 5);
const sheet = PNG.sync.read(readFileSync(join(dir, 'Spritesheets', sheetName)));
const entries = readBinaryIndex(readFileSync(join(dir, 'texturesDataBinary.txt'))).entries;
const list = entries.filter((e) => /^staticSprite/.test(e.name)).slice(0, maxTests);
console.log(`sheet ${sheetName} ${sheet.width}x${sheet.height}; testing ${list.length} staticSprite entries`);

const atlasCache = new Map<number, PNG>();
const atlas = (i: number) => {
  let p = atlasCache.get(i);
  if (!p) {
    p = PNG.sync.read(readFileSync(join(dir, `atlas${i}.png`)));
    atlasCache.set(i, p);
  }
  return p;
};
for (const e of list) {
  const src = atlas(e.atlasIndex);
  const y = src.height - e.y - e.h;
  // search the sheet for this exact block
  let found: { x: number; y: number; diff: number } | null = null;
  for (let sy = 0; sy + e.h <= sheet.height && !found; sy++)
    for (let sx = 0; sx + e.w <= sheet.width; sx++) {
      let diff = 0;
      for (let yy = 0; yy < e.h && diff === 0; yy++)
        for (let xx = 0; xx < e.w; xx++) {
          const a = ((y + yy) * src.width + e.x + xx) * 4;
          const b = ((sy + yy) * sheet.width + sx + xx) * 4;
          for (let k = 0; k < 4; k++) if (src.data[a + k] !== sheet.data[b + k]) diff++;
          if (diff) break;
        }
      if (diff === 0) {
        found = { x: sx, y: sy, diff };
        break;
      }
    }
  console.log(
    `${e.name} ${e.w}x${e.h} at atlas${e.atlasIndex}(${e.x},${e.y}) -> ${found ? `exact match in sheet at (${found.x},${found.y})` : 'no exact match'}`,
  );
}
