// Headless 3D preview of the draw list: orthographic camera with yaw/pitch, per-pixel
// texture sampling, z-buffer, alpha cut at 0.5, 256x256 target, nearest upscale and a
// 1px outline. Mirrors what the app's 256 RT pipeline should look like.
//
// usage: npx tsx tools/render-3d.ts <dir> <anim> <frame> <out.png> [yawDeg] [pitchDeg] [zoom] [rest|pose]

import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import {
  buildFrameDraw,
  inPlaneDegrees,
  parseTextureIndexBinary,
  parseTextureIndexJson,
  rotate,
  toTopLeftOrigin,
  textureName,
  type CharacterProject,
  type TextureEntry,
  type TextureIndex,
} from '../packages/core/src/index';

const [dir, animName, frameArg, outArg, yawArg, pitchArg, zoomArg, poseArg] = process.argv.slice(2);
const frame = Number(frameArg ?? 0);
const yaw = ((Number(yawArg ?? 25) * Math.PI) / 180);
const pitch = ((Number(pitchArg ?? -20) * Math.PI) / 180);
const zoom = Number(zoomArg ?? 1);
const restPose = (poseArg ?? 'pose') === 'rest';
const CELL = 256;
const UNITS = 26;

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
  if (fs.existsSync(bin)) {
    const raw = await parseTextureIndexBinary(new Uint8Array(fs.readFileSync(bin)));
    const heights = [0, 1, 2, 3].map((p) => {
      const file = path.join(dir, `atlas${p}.png`);
      return fs.existsSync(file) ? atlas(p).height : 4096;
    });
    return toTopLeftOrigin(raw, heights);
  }
  return parseTextureIndexJson(fs.readFileSync(path.join(dir, 'texturesData.txt'), 'utf8'));
}
const index = await loadIndex();

function depthCell(sprite: { layerId: string; configIndex: number; side: 0 | 1 }): PNG | null {
  const entry = index.byName.get(textureName(sprite.layerId, sprite.configIndex, 'depth', sprite.side));
  if (!entry) return null;
  const png = atlas(entry.atlasIndex);
  const cellPng = new PNG({ width: entry.w, height: entry.h });
  for (let y = 0; y < entry.h; y++)
    for (let x = 0; x < entry.w; x++) {
      const s = ((entry.y + y) * png.width + (entry.x + x)) * 4;
      const d = (y * entry.w + x) * 4;
      cellPng.data[d] = png.data[s]!;
      cellPng.data[d + 1] = png.data[s + 1]!;
      cellPng.data[d + 2] = png.data[s + 2]!;
      cellPng.data[d + 3] = png.data[s + 3]!;
    }
  return cellPng;
}

function measure(atlasIndex: number, rect: TextureEntry): { x0: number; y0: number; x1: number; y1: number } | null {
  const png = atlas(atlasIndex);
  let x0 = rect.w, y0 = rect.h, x1 = -1, y1 = -1;
  for (let y = 0; y < rect.h; y++)
    for (let x = 0; x < rect.w; x++)
      if (png.data[((rect.y + y) * png.width + (rect.x + x)) * 4 + 3]! >= 8) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
  return x1 < x0 ? null : { x0, y0, x1, y1 };
}

const anim = project.animations.find((a) => a.name === animName);
if (!anim) {
  console.error('animation not found');
  process.exit(1);
}
const draw = buildFrameDraw(project, index, anim, frame, {
  canvasSize: UNITS, side: 0, kind: 'albedo', restPose, tween: true, parentTip: false,
  canvasCenterX: 0, canvasCenterY: 0, extraRotationDeg: 0, depthScale: 1, measure,
});
if (!draw) process.exit(1);

// Camera: orthographic, looking at the character centre.
const ys = draw.bones.map((b) => b.world.y);
const zs = draw.bones.map((b) => b.world.z);
const center = { x: 0, y: (Math.min(...ys) + Math.max(...ys)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2 };
const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
// world -> view: pitch then yaw
function toView(p: { x: number; y: number; z: number }) {
  const dx = p.x - center.x, dy = p.y - center.y, dz = p.z - center.z;
  const x1 = dx * cy + dz * sy;
  const z1 = -dx * sy + dz * cy;
  const y1 = dy * cp - z1 * sp;
  const z2 = dy * sp + z1 * cp;
  return { x: x1, y: y1, z: z2 };
}
const scale = (CELL / 26) * zoom * (CELL / 256) * 256 / (CELL / 26) / 1;
// simple: 1 world unit = (CELL / 26) * zoom pixels
const pxPerUnit = (CELL / UNITS) * zoom;

const color = new Uint8ClampedArray(CELL * CELL * 4);
const depth = new Float32Array(CELL * CELL).fill(-Infinity);

for (const sprite of draw.sprites) {
  const png = atlas(sprite.atlasIndex);
  const depthPng = depthCell(sprite);
  const maxDepthPx = (sprite.side === 0 ? sprite.maxDepthFront : sprite.maxDepthBack) || 8;
  const plainBox = measure(sprite.atlasIndex, sprite.texture);
  const upEntry = index.byName.get(textureName(sprite.layerId, sprite.configIndex, 'scaledUp', 0));
  const upBox = upEntry ? measure(upEntry.atlasIndex, upEntry) : null;
  const pivotLocalX = ((sprite.pivotX - CELL / 2) / CELL) * UNITS;
  const pivotLocalY = ((CELL / 2 - sprite.pivotY) / CELL) * UNITS;
  const planar = (inPlaneDegrees(sprite.quat) * Math.PI) / 180;
  const q = { x: 0, y: 0, z: Math.sin(planar / 2), w: Math.cos(planar / 2) };
  const pivotWorld = rotate(q, { x: pivotLocalX, y: pivotLocalY, z: 0 });
  const origin = { x: sprite.centerX + pivotWorld.x, y: sprite.centerY + pivotWorld.y, z: sprite.spatialDepth + pivotWorld.z };
  const halfW = sprite.width / 2;
  const halfH = sprite.height / 2;
  const cornersLocal = [
    { x: -halfW - pivotLocalX, y: halfH - pivotLocalY, u: 0, v: 0 },
    { x: halfW - pivotLocalX, y: halfH - pivotLocalY, u: CELL, v: 0 },
    { x: -halfW - pivotLocalX, y: -halfH - pivotLocalY, u: 0, v: CELL },
    { x: halfW - pivotLocalX, y: -halfH - pivotLocalY, u: CELL, v: CELL },
  ];
  const corners = cornersLocal.map((c) => {
    const w = rotate(q, { x: c.x, y: c.y, z: 0 });
    const world = { x: origin.x + w.x, y: origin.y + w.y, z: origin.z + w.z };
    const view = toView(world);
    return { x: CELL / 2 + view.x * pxPerUnit, y: CELL / 2 - view.y * pxPerUnit, z: view.z, u: c.u, v: c.v };
  });
  const tris = [
    [corners[0]!, corners[1]!, corners[2]!],
    [corners[1]!, corners[3]!, corners[2]!],
  ];
  const tanYaw = Math.tan(yaw);
  const tanPitch = Math.tan(pitch);
  for (const [a, b, c] of tris) {
    const minX = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x)));
    const maxX = Math.min(CELL - 1, Math.ceil(Math.max(a.x, b.x, c.x)));
    const minY = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y)));
    const maxY = Math.min(CELL - 1, Math.ceil(Math.max(a.y, b.y, c.y)));
    const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    if (Math.abs(area) < 1e-9) continue;
    for (let py = minY; py <= maxY; py++) {
      for (let pxx = minX; pxx <= maxX; pxx++) {
        const px = pxx + 0.5;
        const pyc = py + 0.5;
        const w0 = ((b.x - px) * (c.y - pyc) - (b.y - pyc) * (c.x - px)) / area;
        const w1 = ((c.x - px) * (a.y - pyc) - (c.y - pyc) * (a.x - px)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < -0.001 || w1 < -0.001 || w2 < -0.001) continue;
        const uu = w0 * a.u + w1 * b.u + w2 * c.u;
        const vv = w0 * a.v + w1 * b.v + w2 * c.v;
        let u = Math.round(uu);
        let v = Math.round(vv);
        if (u < 0 || v < 0 || u >= CELL || v >= CELL) continue;
        let depthPx = 0;
        if (depthPng) {
          let du = u;
          let dvp = v;
          if (plainBox && upBox) {
            const pw = plainBox.x1 - plainBox.x0 + 1;
            const ph = plainBox.y1 - plainBox.y0 + 1;
            const uw = upBox.x1 - upBox.x0 + 1;
            const uh = upBox.y1 - upBox.y0 + 1;
            du = Math.round(upBox.x0 + ((u - plainBox.x0) / pw) * uw);
            dvp = Math.round(upBox.y0 + ((v - plainBox.y0) / ph) * uh);
          }
          if (du >= 0 && dvp >= 0 && du < CELL && dvp < CELL) {
            depthPx = (depthPng.data[(dvp * CELL + du) * 4]! / 255) * maxDepthPx;
          }
          // per-fragment parallax: deeper pixels slide with the view angle
          u = Math.round(uu + depthPx * tanYaw);
          v = Math.round(vv - depthPx * tanPitch);
          if (u < 0 || v < 0 || u >= CELL || v >= CELL) continue;
        }
        const sxp = sprite.texture.x + u;
        const syp = sprite.texture.y + v;
        if (sxp < 0 || syp < 0 || sxp >= png.width || syp >= png.height) continue;
        const s = (syp * png.width + sxp) * 4;
        if (png.data[s + 3]! < 128) continue;
        const di = py * CELL + pxx;
        const z = w0 * a.z + w1 * b.z + w2 * c.z + depthPx * (26 / 256) * 0.4;
        if (z <= depth[di]!) continue;
        depth[di] = z;
        const d = di * 4;
        color[d] = png.data[s]!;
        color[d + 1] = png.data[s + 1]!;
        color[d + 2] = png.data[s + 2]!;
        color[d + 3] = 255;
      }
    }
  }
}

// 1px outline on the alpha channel
const outlined = new Uint8ClampedArray(color);
for (let y = 1; y < CELL - 1; y++) {
  for (let x = 1; x < CELL - 1; x++) {
    const i = (y * CELL + x) * 4;
    if (color[i + 3]! > 0) continue;
    const n =
      color[((y - 1) * CELL + x) * 4 + 3]! + color[((y + 1) * CELL + x) * 4 + 3]! +
      color[(y * CELL + x - 1) * 4 + 3]! + color[(y * CELL + x + 1) * 4 + 3]!;
    if (n > 0) {
      outlined[i] = 11; outlined[i + 1] = 15; outlined[i + 2] = 20; outlined[i + 3] = 255;
    }
  }
}

const outSize = 768;
const out = new PNG({ width: outSize, height: outSize });
const sc = CELL / outSize;
for (let y = 0; y < outSize; y++)
  for (let x = 0; x < outSize; x++) {
    const s = (Math.floor(y * sc) * CELL + Math.floor(x * sc)) * 4;
    const d = (y * outSize + x) * 4;
    out.data[d] = outlined[s]!; out.data[d + 1] = outlined[s + 1]!;
    out.data[d + 2] = outlined[s + 2]!; out.data[d + 3] = outlined[s + 3]!;
  }
fs.writeFileSync(outArg, PNG.sync.write(out));
console.log(`wrote ${outArg}: yaw ${(yaw * 180 / Math.PI).toFixed(0)} pitch ${(pitch * 180 / Math.PI).toFixed(0)} zoom ${zoom}`);
