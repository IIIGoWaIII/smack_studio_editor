import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { buildFrameDraw } from '../src/scene';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../src/textureIndex';
import type { CharacterProject } from '../src/format';

const DIR = 'Ari-character_ref';

function albedoBBox(png: PNG, x: number, y: number, w: number, h: number) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      const a = png.data[((y + yy) * png.width + (x + xx)) * 4 + 3]!;
      if (a <= 8) continue;
      if (xx < minX) minX = xx; if (yy < minY) minY = yy;
      if (xx > maxX) maxX = xx; if (yy > maxY) maxY = yy;
    }
  }
  return { x0: minX, y0: minY, x1: maxX, y1: maxY };
}

describe('scene renderer', () => {
  it("places each Ari Idle frame 0 layer pivot on its bone cell position within 1.5 px", async () => {
    const project = JSON.parse(readFileSync(`${DIR}/character.txt`, 'utf8')) as CharacterProject;
    const index = toTopLeftOrigin(
      await parseTextureIndexBinary(new Uint8Array(readFileSync(`${DIR}/texturesDataBinary.txt`))),
      [4096, 4096, 4096, 4096],
    );
    const png = PNG.sync.read(readFileSync(`${DIR}/atlas0.png`));
    const anim = project.animations.find((a) => a.name === 'Idle')!;
    const draw = buildFrameDraw(project, index, anim, 0, {
      side: 0,
      kind: 'albedo',
      restPose: true,
      canvasSize: 26,
      measure: (atlasIndex, rect) => {
        if (atlasIndex !== 0) return { x0: 0, y0: 0, x1: rect.w - 1, y1: rect.h - 1 };
        return albedoBBox(png, rect.x, rect.y, rect.w, rect.h);
      },
    });
    expect(draw).not.toBeNull();
    const byLayer = new Map(draw!.sprites.map((s) => [s.layerId, s]));
    const errors: number[] = [];
    for (const sprite of draw!.sprites) {
      // bone world position for this layer
      const bone = draw!.bones.find((b) => {
        // find layer's bone index
        const layer = project.animationRigs[0]!.animationRigLayers.find((l) => l.uniqueId === sprite.layerId);
        return layer && b.boneIndex === (layer.configurationList[0]?.boneIndices[0] ?? -999);
      });
      if (!bone) continue;
      // pivot in cell px -> rig units should land at bone world (in bind/rest pose, delta is identity, scale 1)
      const unitsPerPx = 26 / 256;
      const pivotCellX = (sprite.pivotX - 128) * unitsPerPx;
      const pivotCellY = (128 - sprite.pivotY) * unitsPerPx;
      // in rest pose with identity delta and scale 1, centerX = bone.world.x + (0 - pivotCell.x)
      // so bone.world.x should equal centerX + pivotCell.x
      const boneX = sprite.centerX + pivotCellX;
      const boneY = sprite.centerY + pivotCellY;
      const errPx = Math.hypot((boneX - bone.world.x) / unitsPerPx, (boneY - bone.world.y) / unitsPerPx);
      errors.push(errPx);
      // Depth model: the card sits at bone z, and depthOffset is carried as a draw-order bias only.
      // The shipped in-app tooltip says it "only changes the ordering in which sprites are drawn,
      // and doesn't change the actual position of the bone".
      expect(sprite.spatialDepth).toBeCloseTo(bone.world.z, 6);
      expect(sprite.depthBias).toBeCloseTo(bone.depthOffset, 6);
    }
    expect(errors.length).toBeGreaterThan(0);
    const mean = errors.reduce((a, b) => a + b, 0) / errors.length;
    expect(mean).toBeLessThan(1.5);
    expect(Math.max(...errors)).toBeLessThan(1.5);
  });
});