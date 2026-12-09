import { describe, expect, it } from 'vitest';
import { DEPTH_UNITS_PER_PX, DEPTH_OFFSET_UNITS, depthBias, layerSortDepth, perPixelDepth, remapScaledUpToPlain } from '../src/depth';

describe('depth model', () => {
  it('converts depthOffset with 26/256 units-per-px', () => {
    expect(DEPTH_UNITS_PER_PX).toBeCloseTo(26 / 256, 10);
    expect(depthBias(256)).toBeCloseTo(256 * DEPTH_OFFSET_UNITS, 10);
    expect(depthBias(-96.30000305175781)).toBeCloseTo(-96.30000305175781 * DEPTH_OFFSET_UNITS, 10);
  });

  it('maps per-pixel depth 0..255 with front/back sign', () => {
    expect(perPixelDepth(0, 17.5128, 13.0341, 0)).toBeCloseTo(0, 10);
    expect(perPixelDepth(255, 17.5128, 13.0341, 'front')).toBeCloseTo(17.5128 * (26 / 256), 10);
    expect(perPixelDepth(255, 17.5128, 13.0341, 1)).toBeCloseTo(-13.0341 * (26 / 256), 10);
    expect(perPixelDepth(128, 10, 10, 'back')).toBeCloseTo(-(128 / 255) * 10 * (26 / 256), 10);
  });

  it('composes layer sort depth', () => {
    expect(layerSortDepth(1.5, 10, 2)).toBeCloseTo(1.5 + 12 * DEPTH_OFFSET_UNITS, 10);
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
