// Stack every layer canvas on the same rect. If the layers were drawn in a shared
// character-space canvas, they assemble into the character with no pivots involved.
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary, parseTextureIndexJson, toTopLeftOrigin } from '../packages/core/src/textureIndex';
import { textureName } from '../packages/core/src/textureIndex';

const dir = process.argv[2]!;
const raw = fs.existsSync(path.join(dir, 'texturesData.txt'))
  ? parseTextureIndexJson(fs.readFileSync(path.join(dir, 'texturesData.txt'), 'utf8'))
  : await parseTextureIndexBinary(new Uint8Array(fs.readFileSync(path.join(dir, 'texturesDataBinary.txt'))));
const atlases = [0, 1].map((i) => PNG.sync.read(fs.readFileSync(path.join(dir, `atlas${i}.png`))));
const index = toTopLeftOrigin(raw, atlases.map((a) => a.height));
const project = JSON.parse(fs.readFileSync(path.join(dir, 'character.txt'), 'utf8'));
const rig = project.animationRigs[0];

const W = 700;
const H = 700;
const out = new PNG({ width: W, height: H });
for (let i = 0; i < W * H; i++) {
  out.data[i * 4] = 18;
  out.data[i * 4 + 1] = 24;
  out.data[i * 4 + 2] = 32;
  out.data[i * 4 + 3] = 255;
}

const canvasPx = 256;
const canvasUnits = Number(process.argv[3] ?? 10);
const centerX = Number(process.argv[4] ?? 0);
const centerY = Number(process.argv[5] ?? 5);
const ppu = H / 14; // pixels per world unit on screen
const drawW = canvasUnits * ppu;
const drawH = canvasUnits * ppu;
const drawX = W / 2 + (centerX - canvasUnits / 2) * ppu;
const drawY = H / 2 - (centerY + canvasUnits / 2) * ppu;

for (const layer of [...rig.animationRigLayers].reverse()) {
  const cfg = layer.configurationList[0]!;
  const name = textureName(layer.uniqueId, 0, 'albedo', 0);
  const e = index.byName.get(name);
  if (!e) {
    console.log('missing', name);
    continue;
  }
  const atlas = atlases[e.atlasIndex]!;
  for (let sy = 0; sy < drawH; sy++) {
    for (let sx = 0; sx < drawW; sx++) {
      const u = sx / drawW;
      const v = sy / drawH;
      const ax = Math.floor(e.x + u * e.w);
      const ay = Math.floor(e.y + v * e.h);
      if (ax >= atlas.width || ay >= atlas.height) continue;
      const si = (ay * atlas.width + ax) * 4;
      const a = atlas.data[si + 3]! / 255;
      if (a < 0.02) continue;
      const dx = Math.floor(drawX + sx);
      const dy = Math.floor(drawY + sy);
      if (dx < 0 || dy < 0 || dx >= W || dy >= H) continue;
      const di = (dy * W + dx) * 4;
      out.data[di] = atlas.data[si]! * a + out.data[di]! * (1 - a);
      out.data[di + 1] = atlas.data[si + 1]! * a + out.data[di + 1]! * (1 - a);
      out.data[di + 2] = atlas.data[si + 2]! * a + out.data[di + 2]! * (1 - a);
    }
  }
}

const outPath = 'C:/Users/rafal/AppData/Local/Temp/opencode/stack_probe.png';
fs.writeFileSync(outPath, PNG.sync.write(out));
console.log('wrote', outPath, 'canvasUnits', canvasUnits, 'center', centerX, centerY, 'canvasPx', canvasPx);
