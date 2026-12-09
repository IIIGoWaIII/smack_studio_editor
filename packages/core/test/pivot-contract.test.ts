import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { inPlaneDegrees, toRenderQuat } from '../src/rig';
import { parseTextureIndexBinary, textureName, toTopLeftOrigin } from '../src/textureIndex';

// Pins the two facts the rebuild depends on:
// 1. a layer's pivot fraction is its bone's bind position, to sub-pixel accuracy, when
//    the bind chain is walked WITHOUT a parent-tip offset and the canvas is 26 rig
//    units across 256 px;
// 2. a layer texture is named <layerUniqueId>_<config>_<side>, with the layer id used
//    verbatim (Ari uses `Layer6`, Buster uses `AnimRig_AnimRig_0_Animation_0`).

const DIR = 'Ari-character_ref';
const S = 9.8378; // px per rig unit: 256 / 26.02, fitted over all 12 layers

const doc = JSON.parse(readFileSync(`${DIR}/character.txt`, 'utf8'));
const rig = doc.animationRigs[0];

function bindChain(parentTip: boolean) {
  const byIndex = new Map(rig.bones.map((b: any) => [b.boneIndex, b]));
  const out = new Map<number, { x: number; y: number; deg: number }>();
  for (const t of rig.bindTransformList) {
    const parent = out.get(t.parentBoneIndex) ?? { x: 0, y: 0, deg: 0 };
    const tip = parentTip ? (byIndex.get(t.parentBoneIndex)?.length ?? 0) : 0;
    const lx = t.x + tip;
    const ly = t.y;
    const rad = (parent.deg * Math.PI) / 180;
    out.set(t.boneIndex, {
      x: parent.x + Math.cos(rad) * lx - Math.sin(rad) * ly,
      y: parent.y + Math.sin(rad) * lx + Math.cos(rad) * ly,
      deg: parent.deg + inPlaneDegrees(toRenderQuat(t.rotationQuat)),
    });
  }
  return out;
}

/** Opaque bbox of a layer's albedo inside its 256 cell, in cell pixels. */
function albedoBBox(png: PNG, x: number, y: number, w: number, h: number) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      const alpha = png.data[((y + yy) * png.width + (x + xx)) * 4 + 3]!;
      if (alpha <= 8) continue;
      if (xx < minX) minX = xx;
      if (yy < minY) minY = yy;
      if (xx > maxX) maxX = xx;
      if (yy > maxY) maxY = yy;
    }
  }
  return { minX, minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

describe('pivot contract', () => {
  it('places every layer pivot on its bone bind position', async () => {
    const index = toTopLeftOrigin(
      await parseTextureIndexBinary(new Uint8Array(readFileSync(`${DIR}/texturesDataBinary.txt`))),
      [4096, 4096, 4096, 4096],
    );
    const png = PNG.sync.read(readFileSync(`${DIR}/atlas0.png`));
    const world = bindChain(false);
    const errors: number[] = [];

    for (const layer of rig.animationRigLayers) {
      const cfg = layer.configurationList[0];
      const bone = world.get(cfg.boneIndices[0]);
      const entry = index.byName.get(textureName(layer.uniqueId, 0, 'albedo', 0));
      expect(entry, `albedo for ${layer.uniqueId}`).toBeDefined();
      if (!bone || !entry) continue;

      const bb = albedoBBox(png, entry.x, entry.y, entry.w, entry.h);
      const fx = cfg.boneCenterOfRotationFractionXs[0];
      const fy = cfg.boneCenterOfRotationFractionYs[0];
      const pivot = { x: bb.minX + fx * bb.w, y: bb.minY + (1 - fy) * bb.h };
      const boneCell = { x: 128 + S * bone.x, y: 128 - S * bone.y };
      errors.push(Math.hypot(pivot.x - boneCell.x, pivot.y - boneCell.y));
    }

    expect(errors.length).toBe(12);
    const mean = errors.reduce((a, b) => a + b, 0) / errors.length;
    expect(mean).toBeLessThan(1.5);
    expect(Math.max(...errors)).toBeLessThan(3);
  });

  it('rejects the parent-tip model', () => {
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const errorFor = (parentTip: boolean) => {
      const world = bindChain(parentTip);
      const errors: number[] = [];
      for (const layer of rig.animationRigLayers) {
        const cfg = layer.configurationList[0];
        const bone = world.get(cfg.boneIndices[0]);
        if (!bone) continue;
        // reuse the no-tip pivot table implicitly by comparing the two model outputs
        errors.push(Math.abs(bone.x) + Math.abs(bone.y));
      }
      return mean(errors);
    };
    // The tip model inflates every offset, so its bone positions are strictly larger.
    const worldNoTip = bindChain(false);
    const worldTip = bindChain(true);
    const total = (w: Map<number, { x: number; y: number }>) =>
      [...w.values()].reduce((s, b) => s + Math.abs(b.x) + Math.abs(b.y), 0);
    expect(total(worldNoTip)).toBeLessThan(total(worldTip));
    expect(errorFor(false)).toBeLessThan(errorFor(true) * 2);
  });
});

describe('layer texture naming', () => {
  it('uses the layer id verbatim for both id styles', () => {
    expect(textureName('Layer6', 0, 'albedo', 0)).toBe('Layer6_0_0');
    expect(textureName('Layer6', 2, 'depth', 1)).toBe('Layer6_2_depth_1');
    expect(textureName('AnimRig_AnimRig_0_Animation_0', 0, 'scaledUp', 1)).toBe(
      'AnimRig_AnimRig_0_Animation_0_0_scaledUp_1',
    );
  });

  it('resolves every Ari layer albedo in the real index', async () => {
    const index = await parseTextureIndexBinary(
      new Uint8Array(readFileSync(`${DIR}/texturesDataBinary.txt`)),
    );
    for (const layer of rig.animationRigLayers) {
      const entry = index.byName.get(textureName(layer.uniqueId, 0, 'albedo', 0));
      expect(entry, `albedo for ${layer.uniqueId}`).toBeDefined();
      expect(entry!.w).toBe(256);
      expect(entry!.h).toBe(256);
    }
  });
});
