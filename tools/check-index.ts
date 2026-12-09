// Check whether each index entry's rect actually holds content in the atlas it names.
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary, parseTextureIndexJson, toTopLeftOrigin } from '../packages/core/src/textureIndex';

const dir = process.argv[2]!;
const jsonPath = path.join(dir, 'texturesData.txt');
const raw = fs.existsSync(jsonPath)
  ? parseTextureIndexJson(fs.readFileSync(jsonPath, 'utf8'))
  : await parseTextureIndexBinary(new Uint8Array(fs.readFileSync(path.join(dir, 'texturesDataBinary.txt'))));
const atlases = [0, 1, 2, 3]
  .map((i) => path.join(dir, `atlas${i}.png`))
  .filter((p) => fs.existsSync(p))
  .map((p) => PNG.sync.read(fs.readFileSync(p)));
const index = toTopLeftOrigin(raw, atlases.map((a) => a.height));

function coverage(img: PNG, x: number, y: number, w: number, h: number): number {
  let opaque = 0;
  let total = 0;
  for (let py = y; py < Math.min(y + h, img.height); py += 3) {
    for (let px = x; px < Math.min(x + w, img.width); px += 3) {
      total++;
      if (img.data[(py * img.width + px) * 4 + 3]! > 8) opaque++;
    }
  }
  return total ? opaque / total : 0;
}

let empty = 0;
let checked = 0;
const emptyNames: string[] = [];
for (const e of index.entries) {
  if (!e.name.startsWith('Layer')) continue;
  const img = atlases[e.atlasIndex];
  if (!img) continue;
  checked++;
  const c = coverage(img, e.x, e.y, e.w, e.h);
  if (c < 0.01) {
    empty++;
    if (emptyNames.length < 8) emptyNames.push(`${e.name}@${e.atlasIndex}:${e.x},${e.y} (${c.toFixed(3)})`);
  }
}
console.log(`${path.basename(dir)}: ${checked} layer entries, ${empty} land on empty space`);
console.log(emptyNames.join('\n'));

// also check how many entries are on each atlas
for (let i = 0; i < atlases.length; i++) {
  const n = index.entries.filter((e) => e.atlasIndex === i).length;
  console.log(`  atlas${i}: ${n} entries, image ${atlases[i]!.width}x${atlases[i]!.height}`);
}
