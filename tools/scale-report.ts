// Compare the drawn artwork bounds with the bone bounds, per character, to see whether
// the canvas scale is right and whether the rig lines up with the art.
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
  type TextureIndex,
} from '../packages/core/src/index';

const base = process.argv[2] ?? 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';

for (const name of fs.readdirSync(base)) {
  const dir = path.join(base, name);
  if (!fs.existsSync(path.join(dir, 'character.txt'))) continue;
  const project = JSON.parse(fs.readFileSync(path.join(dir, 'character.txt'), 'utf8')) as CharacterProject;
  const raw = await loadIndex(dir);
  const atlases = loadAtlases(dir);
  const index = toTopLeftOrigin(raw, atlases.map((a) => a.height));
  const anim = project.animations.find((a) => a.name === 'Idle') ?? project.animations[0]!;
  const draw = buildFrameDraw(project, index, anim, 0, {
    canvasSize: 24.8,
    canvasCenterX: 0.63,
    canvasCenterY: 1.44,
    parentTip: true,
    extraRotationDeg: 0,
    depthScale: 0.1,
    side: 0,
    kind: 'albedo',
    tween: true,
    restPose: true,
  });
  if (!draw) continue;

  // art bounds: union of the opaque pixels actually drawn, in world units
  let ax0 = Infinity;
  let ay0 = Infinity;
  let ax1 = -Infinity;
  let ay1 = -Infinity;
  for (const sprite of draw.sprites) {
    const atlas = atlases[sprite.atlasIndex];
    if (!atlas) continue;
    const b = contentBounds(atlas, sprite.texture);
    if (!b) continue;
    // texture pixels are fractions of the sprite quad
    const angle = (inPlaneDegrees(sprite.quat) * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (const [u, v] of [
      [b.x0, b.y0],
      [b.x1, b.y0],
      [b.x0, b.y1],
      [b.x1, b.y1],
    ] as const) {
      const lx = (u / sprite.texture.w - 0.5) * sprite.width;
      const ly = -(v / sprite.texture.h - 0.5) * sprite.height;
      const wx = sprite.centerX + lx * cos - ly * sin;
      const wy = sprite.centerY + lx * sin + ly * cos;
      ax0 = Math.min(ax0, wx);
      ax1 = Math.max(ax1, wx);
      ay0 = Math.min(ay0, wy);
      ay1 = Math.max(ay1, wy);
    }
  }

  let bx0 = Infinity;
  let by0 = Infinity;
  let bx1 = -Infinity;
  let by1 = -Infinity;
  for (const bone of draw.bones) {
    const angle = (inPlaneDegrees(bone.worldQuat) * Math.PI) / 180;
    const tipX = bone.world.x + Math.cos(angle) * bone.length;
    const tipY = bone.world.y + Math.sin(angle) * bone.length;
    bx0 = Math.min(bx0, bone.world.x, tipX);
    bx1 = Math.max(bx1, bone.world.x, tipX);
    by0 = Math.min(by0, bone.world.y, tipY);
    by1 = Math.max(by1, bone.world.y, tipY);
  }

  const artH = ay1 - ay0;
  const boneH = by1 - by0;
  console.log(
    `${name.padEnd(22)} art ${artH.toFixed(1)}u (${ay0.toFixed(1)}..${ay1.toFixed(1)})  ` +
      `bones ${boneH.toFixed(1)}u (${by0.toFixed(1)}..${by1.toFixed(1)})  ` +
      `art/bones ${(artH / boneH).toFixed(2)}  artX ${ax0.toFixed(1)}..${ax1.toFixed(1)} bonesX ${bx0.toFixed(1)}..${bx1.toFixed(1)}`,
  );
}

function contentBounds(atlas: PNG, rect: { x: number; y: number; w: number; h: number }) {
  let x0 = rect.w;
  let y0 = rect.h;
  let x1 = -1;
  let y1 = -1;
  for (let v = 0; v < rect.h; v++) {
    for (let u = 0; u < rect.w; u++) {
      const ax = rect.x + u;
      const ay = rect.y + v;
      if (ax >= atlas.width || ay >= atlas.height) continue;
      if (atlas.data[(ay * atlas.width + ax) * 4 + 3]! < 8) continue;
      if (u < x0) x0 = u;
      if (u > x1) x1 = u;
      if (v < y0) y0 = v;
      if (v > y1) y1 = v;
    }
  }
  return x1 < x0 ? null : { x0, y0, x1, y1 };
}

async function loadIndex(dir: string): Promise<TextureIndex> {
  const binPath = path.join(dir, 'texturesDataBinary.txt');
  if (fs.existsSync(binPath)) {
    try {
      return await parseTextureIndexBinary(new Uint8Array(fs.readFileSync(binPath)));
    } catch {
      /* fall through */
    }
  }
  return parseTextureIndexJson(fs.readFileSync(path.join(dir, 'texturesData.txt'), 'utf8'));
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
