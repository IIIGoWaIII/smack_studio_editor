// Show the game's own baked frames side by side, as ground truth for pose and scale.
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary, parseTextureIndexJson, toTopLeftOrigin } from '../packages/core/src/textureIndex';

const dir = process.argv[2]!;
const prefix = process.argv[3] ?? 'Baked_Animation_0_';
const count = Number(process.argv[4] ?? 6);
const zoom = 4;

const jsonPath = path.join(dir, 'texturesData.txt');
const raw = fs.existsSync(jsonPath)
  ? parseTextureIndexJson(fs.readFileSync(jsonPath, 'utf8'))
  : await parseTextureIndexBinary(new Uint8Array(fs.readFileSync(path.join(dir, 'texturesDataBinary.txt'))));
const atlases = [0, 1, 2, 3]
  .map((i) => path.join(dir, `atlas${i}.png`))
  .filter((p) => fs.existsSync(p))
  .map((p) => PNG.sync.read(fs.readFileSync(p)));
const index = toTopLeftOrigin(raw, atlases.map((a) => a.height));

const picks = [];
for (let i = 0; i < count; i++) {
  const e = index.byName.get(`${prefix}${i}`);
  if (e) picks.push(e);
}
if (!picks.length) {
  console.log('no baked entries for', prefix);
  const names = index.entries.filter((e) => e.name.startsWith('Baked')).slice(0, 5).map((e) => e.name);
  console.log('examples:', names.join(', '));
  process.exit(0);
}

const cellW = 80 * zoom;
const cellH = 110 * zoom;
const out = new PNG({ width: cellW * picks.length, height: cellH });
for (let i = 0; i < out.width * out.height; i++) {
  out.data[i * 4] = 30;
  out.data[i * 4 + 1] = 34;
  out.data[i * 4 + 2] = 40;
  out.data[i * 4 + 3] = 255;
}
picks.forEach((e, i) => {
  const atlas = atlases[e.atlasIndex]!;
  console.log(e.name, 'atlas', e.atlasIndex, 'rect', e.x, e.y, e.w, e.h);
  for (let py = 0; py < e.h; py++) {
    for (let px = 0; px < e.w; px++) {
      const si = ((e.y + py) * atlas.width + e.x + px) * 4;
      const a = atlas.data[si + 3]! / 255;
      if (a < 0.02) continue;
      for (let dy = 0; dy < zoom; dy++) {
        for (let dx = 0; dx < zoom; dx++) {
          const ox = i * cellW + px * zoom + dx;
          const oy = py * zoom + dy;
          if (ox >= out.width || oy >= out.height) continue;
          const di = (oy * out.width + ox) * 4;
          out.data[di] = atlas.data[si]! * a + out.data[di]! * (1 - a);
          out.data[di + 1] = atlas.data[si + 1]! * a + out.data[di + 1]! * (1 - a);
          out.data[di + 2] = atlas.data[si + 2]! * a + out.data[di + 2]! * (1 - a);
        }
      }
    }
  }
});
const outPath = 'C:/Users/rafal/AppData/Local/Temp/opencode/baked.png';
fs.writeFileSync(outPath, PNG.sync.write(out));
console.log('wrote', outPath);
