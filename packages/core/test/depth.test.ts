import { describe, expect, it } from 'vitest';
import { compareLayerDrawOrder, layerDepth, perPixelDepth, remapScaledUpToPlain } from '../src/depth';
import { DEPTH_UNITS_PER_PX } from '../src/depth';

describe('depth model', () => {
  it('converts canvas pixels with 26/256 units-per-px', () => {
    expect(DEPTH_UNITS_PER_PX).toBeCloseTo(26 / 256, 10);
  });

  it('separates the layer position from the draw-order bias', () => {
    const d = layerDepth(1.5, -96.3);
    // Position is bone z only: depthOffset never moves geometry.
    expect(d.spatial).toBe(1.5);
    expect(d.bias).toBe(-96.3);
  });

  it('orders by bias first and bone z as the tie-break', () => {
    // Ari: head depthOffset -96.30 draws in front of the legs at +32.64, whatever bone z says.
    expect(compareLayerDrawOrder(layerDepth(0, -96.3), layerDepth(19, 32.64))).toBeGreaterThan(0);
    // Equal bias falls back to bone z, in the direction the sign study picked: smaller z is further
    // forward (`-z` contradicts the authored stack on 43.1% of pairs, `z` on 56.9%).
    expect(compareLayerDrawOrder(layerDepth(-2, 0), layerDepth(2, 0))).toBeGreaterThan(0);
    expect(compareLayerDrawOrder(layerDepth(2, 0), layerDepth(-2, 0))).toBeLessThan(0);
  });

  it('maps per-pixel depth 0..255 with front/back sign', () => {
    expect(perPixelDepth(0, 17.5128, 13.0341, 0)).toBeCloseTo(0, 10);
    expect(perPixelDepth(255, 17.5128, 13.0341, 'front')).toBeCloseTo(17.5128 * (26 / 256), 10);
    expect(perPixelDepth(255, 17.5128, 13.0341, 1)).toBeCloseTo(-13.0341 * (26 / 256), 10);
    expect(perPixelDepth(128, 10, 10, 'back')).toBeCloseTo(-(128 / 255) * 10 * (26 / 256), 10);
  });

  it('remapScaledUpToPlain is identity when boxes are equal', () => {
    const box = { minX: 10, minY: 20, maxX: 110, maxY: 220 };
    expect(remapScaledUpToPlain(0, 0, box, box)).toEqual({ u: 0, v: 0 });
    expect(remapScaledUpToPlain(1, 1, box, box)).toEqual({ u: 1, v: 1 });
    expect(remapScaledUpToPlain(0.25, 0.5, box, box).u).toBeCloseTo(0.25, 10);
    expect(remapScaledUpToPlain(0.25, 0.5, box, box).v).toBeCloseTo(0.5, 10);
  });

  it('remaps scaled-up uv into plain bbox space', () => {
    const plain = { minX: 100, minY: 100, maxX: 200, maxY: 200 }; // 100px
    const up = { minX: 50, minY: 50, maxX: 250, maxY: 250 }; // 200px
    // center of up box maps to center of plain box in plain coords
    const p = remapScaledUpToPlain(0.5, 0.5, plain, up);
    expect(p.u).toBeCloseTo(0.5, 10);
    expect(p.v).toBeCloseTo(0.5, 10);
    // top-left of up box is outside plain box
    const tl = remapScaledUpToPlain(0, 0, plain, up);
    expect(tl.u).toBeCloseTo(-0.5, 10);
    expect(tl.v).toBeCloseTo(-0.5, 10);
  });
});
