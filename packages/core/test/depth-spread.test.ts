import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { animationDepthSpread } from '../src/scene';
import type { CharacterProject } from '../src/format';

const project = JSON.parse(readFileSync('Ari-character_ref/character.txt', 'utf8')) as CharacterProject;

describe('animation depth spread', () => {
  it('reports the widest frame of an animation, not one frame', () => {
    const anim = project.animations.find((a) => a.name === 'Down strong')!;
    // tools/depth-spread-probe.ts: Down strong authors 0.98..4.63 rig units across its 11 frames.
    expect(animationDepthSpread(project, anim, { tween: true })).toBeCloseTo(4.632, 2);
  });

  it('is zero for an animation with no rig keyframes', () => {
    const anim = project.animations.find((a) => a.name === 'Down strong')!;
    const empty = { ...anim, animationRigKeyframesDict_keys: [], animationRigKeyframesDict_values: [] };
    expect(animationDepthSpread(project, empty, { tween: true })).toBe(0);
  });
});
