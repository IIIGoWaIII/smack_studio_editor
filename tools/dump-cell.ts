// Dumps one sprite's atlas cell and its alpha bbox so the padding question can be settled
// by looking at the actual texels.
//
// usage: npx tsx tools/dump-cell.ts <characterDir> <animation> <frame> <layerId> <out.png>
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import {
  buildFrameDraw,
  parseTextureIndexBinary,
  parseTextureIndexJson,
  toTopLeftOrigin,
  type CharacterProject,
  type TextureEntry,
  type TextureIndex,
} from '../packages/core/src/index';

const [dir, animName, frameArg, layerArg, outArg] = process.argv.slice(2);
const frame = Number(frameArg);
const CELL = 256;

const project = JSON.parse(fs.readFileSync(path.join(dir, 'character.txt'), 'utf8')) as CharacterProject;
const PNGS = new Map<string, PNG>();
function atlas(p: number): PNG {
  const file = path.join(dir, `atlas${p}.png`);
  let png = PNGS.get(file);
  if (!png) {
    png = PNG.sync.read(fs.readFileSync(file));
    PNGS.set(file, png);
  }
  return png;
}

async function loadIndex(): Promise<TextureIndex> {
  const bin = path.join(dir, 'texturesDataBinary.txt');
  const json = path.join(dir, 'texturesData.txt');
  if (fs.existsSync(bin)) {
    const raw = await parseTextureIndexBinary(new Uint8Array(fs.readFileSync(bin)));
    const pages = [...new Set(raw.entries.map((e) => e.atlasIndex))].sort((a, b) => a - b);
    const heights = pages.map((p) => {
      const file = path.join(dir, `atlas${p}.png`);
      return PNGS.get(file)?.height ?? 4096;
    });
    return toTopLeftOrigin(raw, heights);
  }
  return parseTextureIndexJson(fs.readFileSync(json, 'utf8'));
}

const index = await loadIndex();
const anim = project.animations.find((a) => a.name === animName);
const draw = buildFrameDraw(project, index, anim, frame, {
  canvasSize: 26,
  side: 0,
  kind: 'albedo',
  restPose: false,
  tween: true,
  parentTip: false,
});

const sprite = draw.sprites.find((s) => s.layerId.includes(layerArg) || String(s.layerId) === layerArg);
if (!sprite) {
  console.log('layers:', draw.sprites.map((s) => s.layerId).join(', '));
  process.exit(1);
}

const entry: TextureEntry = sprite.texture;
const png = atlas(sprite.atlasIndex);
const out = new PNG({ width: CELL, height: CELL });
let opaque = 0;
let black = 0;
let minX = CELL;
let minY = CELL;
let maxX = -1;
let maxY = -1;
for (let y = 0; y < CELL; y++) {
  for (let x = 0; x < CELL; x++) {
    const sx = entry.x + x;
    const sy = entry.y + y;
    const s = (sy * png.width + sx) * 4;
    const d = (y * CELL + x) * 4;
    const a = png.data[s + 3]!;
    out.data[d] = png.data[s]!;
    out.data[d + 1] = png.data[s + 1]!;
    out.data[d + 2] = png.data[s + 2]!;
    out.data[d + 3] = a;
    if (a >= 128) {
      opaque++;
      if (png.data[s]! === 0 && png.data[s + 1]! === 0 && png.data[s + 2]! === 0) black++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
}
fs.writeFileSync(outArg, PNG.sync.write(out));
console.log(
  `layer ${sprite.layerId} cell ${entry.x},${entry.y} ${entry.w}x${entry.h} quad ${sprite.width}x${sprite.height}`,
);
console.log(`opaque ${opaque} black ${black} (${((100 * black) / Math.max(1, opaque)).toFixed(1)}%) art bbox ${minX},${minY}..${maxX},${maxY}`);
