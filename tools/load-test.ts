// Loading test: parse every installed character, build a frame, draw a thumbnail, and
// write one contact sheet plus a pass/fail table. A regression shows up as a broken or
// missing cell instead of a bug report.
//
// usage: npx tsx tools/load-test.ts [charactersDir] [--pose idle|rest] [out.png]

import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import {
  buildFrameDraw,
  inPlaneDegrees,
  parseTextureIndexBinary,
  parseTextureIndexJson,
  toTopLeftOrigin,
  type CharacterProject,
  type FrameDraw,
  type TextureIndex,
} from '../packages/core/src/index';

const args = process.argv.slice(2);
const pose = args.includes('--pose') ? (args[args.indexOf('--pose') + 1] ?? 'rest') : 'rest';
const positional = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--pose');
const dirRoot = positional[0] ?? 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
const outPath = positional[1] ?? 'C:/Users/rafal/AppData/Local/Temp/opencode/load-test.png';

const CELL = 300;
const COLS = 4;
const PAD = 10;

interface Result {
  name: string;
  ok: boolean;
  detail: string;
  image: PNG | null;
}

const names = fs
  .readdirSync(dirRoot, { withFileTypes: true })
  .filter((d) => d.isDirectory() && fs.existsSync(path.join(dirRoot, d.name, 'character.txt')))
  .map((d) => d.name)
  .sort();

const results: Result[] = [];
for (const name of names) {
  const dir = path.join(dirRoot, name);
  try {
    results.push(await testCharacter(name, dir));
  } catch (err) {
    results.push({ name, ok: false, detail: (err as Error).message.slice(0, 160), image: null });
  }
}

async function testCharacter(name: string, dir: string): Promise<Result> {
  const project = JSON.parse(fs.readFileSync(path.join(dir, 'character.txt'), 'utf8')) as CharacterProject;
  const rawIndex = await loadIndex(dir);
  const atlases = loadAtlases(dir);
  const index = toTopLeftOrigin(rawIndex, atlases.map((a) => a.height));

  const anim = project.animations.find((a) => a.name === 'Idle') ?? project.animations[0];
  if (!anim) throw new Error('no animations');

  const measure = (atlasIndex: number, rect: { x: number; y: number; w: number; h: number }) => {
    const atlas = atlases[atlasIndex];
    if (!atlas) return null;
    let x0 = rect.w;
    let y0 = rect.h;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < rect.h; y++) {
      for (let x = 0; x < rect.w; x++) {
        const ax = rect.x + x;
        const ay = rect.y + y;
        if (ax >= atlas.width || ay >= atlas.height) continue;
        if (atlas.data[(ay * atlas.width + ax) * 4 + 3]! < 8) continue;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
    return x1 < x0 ? null : { x0, y0, x1, y1 };
  };

  const base = {
    canvasSize: 26,
    canvasCenterX: 0,
    canvasCenterY: 0,
    parentTip: false,
    extraRotationDeg: 0,
    depthScale: 1,
    side: 0 as const,
    kind: 'albedo' as const,
    tween: true,
    measure,
  };

  const draw = buildFrameDraw(project, index, anim, 0, {
    ...base,
    restPose: pose === 'rest',
  });
  if (!draw) throw new Error('no draw list');
  if (!draw.sprites.length) throw new Error('no sprites resolved');

  const image = new PNG({ width: CELL, height: CELL });
  for (let i = 0; i < CELL * CELL; i++) {
    image.data[i * 4] = 22;
    image.data[i * 4 + 1] = 27;
    image.data[i * 4 + 2] = 34;
    image.data[i * 4 + 3] = 255;
  }

  // Render big at a fixed scale, then crop to the drawn pixels and fit them into the
  // cell. Fitting the 256 px layer canvases instead leaves the art tiny.
  const BIG = 900;
  const big = new PNG({ width: BIG, height: BIG });
  for (let i = 0; i < BIG * BIG; i++) {
    big.data[i * 4] = 0;
    big.data[i * 4 + 1] = 0;
    big.data[i * 4 + 2] = 0;
    big.data[i * 4 + 3] = 0;
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of draw.sprites) {
    const r = Math.hypot(s.width, s.height) / 2;
    minX = Math.min(minX, s.centerX - r);
    maxX = Math.max(maxX, s.centerX + r);
    minY = Math.min(minY, s.centerY - r);
    maxY = Math.max(maxY, s.centerY + r);
  }
  const span = Math.max(1, maxX - minX, maxY - minY);
  const scale = (BIG * 0.9) / span;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  for (const sprite of draw.sprites) {
    const atlas = atlases[sprite.atlasIndex];
    if (!atlas) continue;
    drawSprite(big, BIG, atlas, sprite, scale, cx, cy);
  }

  // alpha bounds of what was actually drawn
  let bx0 = BIG;
  let by0 = BIG;
  let bx1 = -1;
  let by1 = -1;
  for (let y = 0; y < BIG; y++) {
    for (let x = 0; x < BIG; x++) {
      if (big.data[(y * BIG + x) * 4 + 3]! < 8) continue;
      if (x < bx0) bx0 = x;
      if (x > bx1) bx1 = x;
      if (y < by0) by0 = y;
      if (y > by1) by1 = y;
    }
  }
  if (bx1 < bx0 || by1 < by0) throw new Error('nothing drawn');
  const cropW = bx1 - bx0 + 1;
  const cropH = by1 - by0 + 1;
  const fit = (CELL - PAD * 2) / Math.max(cropW, cropH);
  const offX = (CELL - cropW * fit) / 2;
  const offY = (CELL - cropH * fit) / 2;
  for (let y = 0; y < CELL; y++) {
    for (let x = 0; x < CELL; x++) {
      const sx = Math.floor(bx0 + (x - offX) / fit);
      const sy = Math.floor(by0 + (y - offY) / fit);
      if (sx < 0 || sy < 0 || sx >= BIG || sy >= BIG) continue;
      const si = (sy * BIG + sx) * 4;
      const a = big.data[si + 3]! / 255;
      if (a < 0.01) continue;
      const di = (y * CELL + x) * 4;
      image.data[di] = big.data[si]! * a + image.data[di]! * (1 - a);
      image.data[di + 1] = big.data[si + 1]! * a + image.data[di + 1]! * (1 - a);
      image.data[di + 2] = big.data[si + 2]! * a + image.data[di + 2]! * (1 - a);
    }
  }

  // bones, mapped through the same crop
  const mapToCell = (bx: number, by: number): [number, number] => [
    offX + (bx - bx0) * fit,
    offY + (by - by0) * fit,
  ];
  for (const bone of draw.bones) {
    const angle = (inPlaneDegrees(bone.worldQuat) * Math.PI) / 180;
    const x0 = BIG / 2 + (bone.world.x - cx) * scale;
    const y0 = BIG / 2 - (bone.world.y - cy) * scale;
    const x1 = BIG / 2 + (bone.world.x + Math.cos(angle) * bone.length - cx) * scale;
    const y1 = BIG / 2 - (bone.world.y + Math.sin(angle) * bone.length - cy) * scale;
    drawLine(image, mapToCell(x0, y0), mapToCell(x1, y1));
  }

  return { name, ok: true, detail: `${draw.sprites.length} sprites, ${draw.skipped.length} skipped`, image };
}

function drawLine(image: PNG, a: [number, number], b: [number, number]) {
  const steps = Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])));
  for (let i = 0; i <= steps; i++) {
    const t = steps === 0 ? 0 : i / steps;
    const x = Math.round(a[0] + (b[0] - a[0]) * t);
    const y = Math.round(a[1] + (b[1] - a[1]) * t);
    if (x < 0 || y < 0 || x >= CELL || y >= CELL) continue;
    const i4 = (y * CELL + x) * 4;
    image.data[i4] = Math.min(255, image.data[i4]! + 55);
    image.data[i4 + 1] = Math.min(255, image.data[i4 + 1]! + 85);
    image.data[i4 + 2] = Math.min(255, image.data[i4 + 2]! + 105);
  }
}

function drawSprite(
  image: PNG,
  size: number,
  atlas: PNG,
  sprite: FrameDraw['sprites'][number],
  scale: number,
  cx: number,
  cy: number,
) {
  const angle = (inPlaneDegrees(sprite.quat) * Math.PI) / 180;
  const cos = Math.cos(-angle);
  const sin = Math.sin(-angle);
  const halfW = sprite.width / 2;
  const halfH = sprite.height / 2;
  const margin = Math.hypot(halfW, halfH) + 1;

  const sx0 = Math.max(0, Math.floor(size / 2 + (sprite.centerX - margin - cx) * scale));
  const sx1 = Math.min(size - 1, Math.ceil(size / 2 + (sprite.centerX + margin - cx) * scale));
  const sy0 = Math.max(0, Math.floor(size / 2 - (sprite.centerY + margin - cy) * scale));
  const sy1 = Math.min(size - 1, Math.ceil(size / 2 - (sprite.centerY - margin - cy) * scale));

  for (let py = sy0; py <= sy1; py++) {
    for (let px = sx0; px <= sx1; px++) {
      const wx = (px - size / 2) / scale + cx;
      const wy = -(py - size / 2) / scale + cy;
      const dx = wx - sprite.centerX;
      const dy = wy - sprite.centerY;
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      if (Math.abs(lx) > halfW || Math.abs(ly) > halfH) continue;
      const u = (lx + halfW) / sprite.width;
      const v = (ly + halfH) / sprite.height;
      const ax = Math.floor(sprite.texture.x + u * sprite.texture.w);
      const ay = Math.floor(sprite.texture.y + (1 - v) * sprite.texture.h);
      if (ax < 0 || ay < 0 || ax >= atlas.width || ay >= atlas.height) continue;
      const si = (ay * atlas.width + ax) * 4;
      const a = atlas.data[si + 3]! / 255;
      if (a < 0.02) continue;
      const di = (py * size + px) * 4;
      image.data[di] = atlas.data[si]! * a + image.data[di]! * (1 - a);
      image.data[di + 1] = atlas.data[si + 1]! * a + image.data[di + 1]! * (1 - a);
      image.data[di + 2] = atlas.data[si + 2]! * a + image.data[di + 2]! * (1 - a);
      image.data[di + 3] = Math.min(255, image.data[di + 3]! + 255 * a);
    }
  }
}

function drawBone(
  image: PNG,
  toScreen: (x: number, y: number) => [number, number],
  bone: FrameDraw['bones'][number],
) {
  const angle = (inPlaneDegrees(bone.worldQuat) * Math.PI) / 180;
  const [x0, y0] = toScreen(bone.world.x, bone.world.y);
  const [x1, y1] = toScreen(
    bone.world.x + Math.cos(angle) * bone.length,
    bone.world.y + Math.sin(angle) * bone.length,
  );
  const steps = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)));
  for (let i = 0; i <= steps; i++) {
    const t = steps === 0 ? 0 : i / steps;
    const x = Math.round(x0 + (x1 - x0) * t);
    const y = Math.round(y0 + (y1 - y0) * t);
    if (x < 0 || y < 0 || x >= CELL || y >= CELL) continue;
    const i4 = (y * CELL + x) * 4;
    image.data[i4] = 110;
    image.data[i4 + 1] = 190;
    image.data[i4 + 2] = 255;
  }
}

async function loadIndex(dir: string): Promise<TextureIndex> {
  const binPath = path.join(dir, 'texturesDataBinary.txt');
  if (fs.existsSync(binPath)) {
    try {
      return await parseTextureIndexBinary(new Uint8Array(fs.readFileSync(binPath)));
    } catch {
      // fall through to the JSON form
    }
  }
  const jsonPath = path.join(dir, 'texturesData.txt');
  if (fs.existsSync(jsonPath)) return parseTextureIndexJson(fs.readFileSync(jsonPath, 'utf8'));
  throw new Error('no texture index');
}

function loadAtlases(dir: string): PNG[] {
  const out: PNG[] = [];
  for (let i = 0; i < 4; i++) {
    const p = path.join(dir, `atlas${i}.png`);
    if (!fs.existsSync(p)) break;
    out.push(PNG.sync.read(fs.readFileSync(p)));
  }
  return out;
}

const rows = Math.ceil(results.length / COLS);
const sheet = new PNG({ width: COLS * CELL, height: rows * CELL });
for (let i = 0; i < sheet.width * sheet.height; i++) {
  sheet.data[i * 4] = 12;
  sheet.data[i * 4 + 1] = 16;
  sheet.data[i * 4 + 2] = 21;
  sheet.data[i * 4 + 3] = 255;
}
results.forEach((r, i) => {
  if (!r.image) return;
  const ox = (i % COLS) * CELL;
  const oy = Math.floor(i / COLS) * CELL;
  for (let y = 0; y < CELL; y++) {
    for (let x = 0; x < CELL; x++) {
      const si = (y * CELL + x) * 4;
      const di = ((oy + y) * sheet.width + ox + x) * 4;
      sheet.data[di] = r.image.data[si]!;
      sheet.data[di + 1] = r.image.data[si + 1]!;
      sheet.data[di + 2] = r.image.data[si + 2]!;
    }
  }
});
fs.writeFileSync(outPath, PNG.sync.write(sheet));

console.log(`pose: ${pose}`);
for (const [i, r] of results.entries()) {
  const slot = `row ${Math.floor(i / COLS) + 1}, col ${(i % COLS) + 1}`;
  console.log(`${String(i).padStart(2)} ${r.name.padEnd(22)} ${r.ok ? 'ok ' : 'ERR'} ${r.detail.padEnd(36)} ${slot}`);
}
const failed = results.filter((r) => !r.ok);
console.log(`wrote ${outPath} (${results.length} characters, ${failed.length} failed)`);

if (failed.length) {
  console.error(`FAILED: ${failed.map((f) => `${f.name} (${f.detail})`).join('; ')}`);
  process.exit(1);
}
