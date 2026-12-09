// Reports each layer's depth-map support so a collapsing volume can be traced to its data.
//
// usage: npx tsx tools/depth-support.ts <characterDir> <animation> <frame>
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import {
  buildFrameDraw,
  parseTextureIndexBinary,
  parseTextureIndexJson,
  toTopLeftOrigin,
  textureName,
  type CharacterProject,
  type TextureIndex,
} from '../packages/core/src/index';

const [dir, animName, frameArg] = process.argv.slice(2);
const frame = Number(frameArg);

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
    const heights = pages.map((p) => atlas(p).height);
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

console.log('layer        depth cell(side 0)                support  mean   maxDepthF/B');
for (const sprite of draw.sprites) {
  const entry = index.byName.get(textureName(sprite.layerId, sprite.configIndex, 'depth', 0));
  if (!entry) {
    console.log(`${sprite.layerId.padEnd(12)} (no depth entry)              ${sprite.maxDepthFront ?? '-'} / ${sprite.maxDepthBack ?? '-'}`);
    continue;
  }
  const png = atlas(entry.atlasIndex);
  let opaque = 0;
  let sum = 0;
  let max = 0;
  for (let y = 0; y < entry.h; y++) {
    for (let x = 0; x < entry.w; x++) {
      const i = ((entry.y + y) * png.width + (entry.x + x)) * 4;
      const v = png.data[i]!;
      if (v > 8) opaque++;
      sum += v;
      if (v > max) max = v;
    }
  }
  const n = entry.w * entry.h;
  const pct = ((100 * opaque) / n).toFixed(0);
  console.log(
    `${sprite.layerId.padEnd(12)} ${String(entry.x).padStart(5)},${String(entry.y).padStart(5)} ${entry.w}x${entry.h}`.padEnd(45) +
      `${pct.padStart(5)}%  ${(sum / n).toFixed(0).padStart(4)}   ${sprite.maxDepthFront ?? '-'} / ${sprite.maxDepthBack ?? '-'}`,
  );
}
