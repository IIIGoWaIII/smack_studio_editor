import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary } from '../packages/core/src/textureIndex';

const raw = await parseTextureIndexBinary(
  new Uint8Array(readFileSync('Ari-character_ref/texturesDataBinary.txt')),
);
const png = PNG.sync.read(readFileSync('Ari-character_ref/atlas0.png'));

const counts = new Map<string, number>();
for (const e of raw.entries) counts.set(e.name, (counts.get(e.name) ?? 0) + 1);
const dupes = [...counts.entries()].filter(([, n]) => n > 1);
console.log(`entries=${raw.entries.length} uniqueNames=${counts.size} duplicatedNames=${dupes.length}`);
console.log(dupes.slice(0, 20).map(([n, c]) => `${n} x${c}`).join('\n'));

function coverage(x: number, y: number, w: number, h: number): number {
  if (x < 0 || y < 0 || x + w > png.width || y + h > png.height) return -1;
  let n = 0;
  for (let yy = 0; yy < h; yy++)
    for (let xx = 0; xx < w; xx++) if (png.data[((y + yy) * png.width + (x + xx)) * 4 + 3]! > 8) n++;
  return n / (w * h);
}

// Find, for one layer albedo, the translation inside a +-1024 search window that
// maximises non-transparent coverage. That reveals the real origin convention.
for (const name of ['Layer6_0_0', 'Layer4_0_0', 'Layer1_0_0', 'Layer15_0_0']) {
  const e = raw.byName.get(name)!;
  console.log(`\n${name} nominal=(${e.x},${e.y},${e.w},${e.h}) asIs=${(coverage(e.x, e.y, e.w, e.h) * 100).toFixed(2)}%`);
  let best = { dx: 0, dy: 0, c: -1 };
  for (let dy = -1024; dy <= 1024; dy += 256) {
    for (let dx = -1024; dx <= 1024; dx += 256) {
      const c = coverage(e.x + dx, e.y + dy, e.w, e.h);
      if (c > best.c) best = { dx, dy, c };
    }
  }
  console.log(`  best offset dx=${best.dx} dy=${best.dy} coverage=${(best.c * 100).toFixed(2)}%`);
}
