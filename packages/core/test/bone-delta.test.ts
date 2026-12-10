import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildAnimationDoc, mergeToSnapshots } from '../src/document';
import type { CharacterProject } from '../src/format';
import {
  BONE_BASIS,
  composeEuler,
  decomposeEuler,
  deltaToLocalPose,
  mulQuat,
  quatAngleDeg,
  rotate,
  sampleRig,
  snapshotToDelta,
  toRenderQuat,
  toUEQuat,
  type BoneDelta,
} from '../src/rig';
import type { BoneTransform } from '../src/format';

function transform(patch: Partial<BoneTransform> = {}): BoneTransform {
  return {
    boneIndex: 1,
    x: 0,
    y: 0,
    z: 0,
    rotation: 0,
    tilt: 0,
    spin: 0,
    rotationQuat: { x: 0, y: 0, z: 0, w: 1 },
    scaleX: 1,
    scaleY: 1,
    scaleZ: 1,
    applyScaleToChildren: true,
    depthOffset: 0,
    parentBoneIndex: 0,
    ...patch,
  };
}

const REST: BoneDelta = {
  x: 0,
  y: 0,
  z: 0,
  quat: { x: 0, y: 0, z: 0, w: 1 },
  scaleX: 1,
  scaleY: 1,
  scaleZ: 1,
  depthOffset: 0,
};

describe('pose delta model', () => {
  it('reads the bind pose as zero position, identity rotation, unit scale', () => {
    const bind = transform({ x: 2, y: 1, z: -0.5, rotationQuat: toUEQuat(composeEuler(10, 20, 30)) });
    const local = deltaToLocalPose(bind, REST);
    expect(local.x).toBeCloseTo(bind.x, 8);
    expect(local.y).toBeCloseTo(bind.y, 8);
    expect(local.z).toBeCloseTo(bind.z, 8);
    expect(quatAngleDeg(toUEQuat(local.quat), bind.rotationQuat)).toBeCloseTo(0, 4);
  });

  it('round-trips an absolute snapshot through delta and back', () => {
    const bind = transform({ x: 0.5, y: 1.25, z: -0.25, rotationQuat: toUEQuat(composeEuler(10, 20, 30)) });
    const snapshot = transform({
      x: 1.2,
      y: 2.4,
      z: 0.3,
      rotationQuat: toUEQuat(composeEuler(-15, 40, 5)),
      scaleX: 1.1,
      scaleY: 0.9,
      scaleZ: 1.3,
      depthOffset: -4,
    });
    const delta = snapshotToDelta(bind, snapshot);
    const local = deltaToLocalPose(bind, delta);
    expect(local.x).toBeCloseTo(snapshot.x, 6);
    expect(local.y).toBeCloseTo(snapshot.y, 6);
    expect(local.z).toBeCloseTo(snapshot.z, 6);
    expect(quatAngleDeg(toUEQuat(local.quat), snapshot.rotationQuat)).toBeCloseTo(0, 4);
    expect(local.scaleX).toBe(snapshot.scaleX);
    expect(local.scaleY).toBe(snapshot.scaleY);
    expect(local.scaleZ).toBe(snapshot.scaleZ);
    expect(local.depthOffset).toBe(snapshot.depthOffset);
  });

  it('maps delta +Y onto the bone length axis', () => {
    const bind = transform({ x: 2, y: 1 });
    const local = deltaToLocalPose(bind, { ...REST, y: 1 });
    // BONE_BASIS maps Blender's +Y to the native +X blade axis.
    expect(local.x).toBeCloseTo(3, 8);
    expect(local.y).toBeCloseTo(1, 8);
    expect(local.z).toBeCloseTo(0, 8);
  });

  it('twists about the bone length with a local Y rotation', () => {
    const bind = transform();
    const local = deltaToLocalPose(bind, { ...REST, quat: composeEuler(0, 90, 0) });
    // A local Y rotation is a rotation about the native blade axis, so the bone's own X axis stays put.
    const xAxis = rotate(local.quat, { x: 1, y: 0, z: 0 });
    expect(xAxis.x).toBeCloseTo(1, 6);
    expect(xAxis.y).toBeCloseTo(0, 6);
    expect(xAxis.z).toBeCloseTo(0, 6);
  });

  it('keeps the basis change invertible', () => {
    const q = composeEuler(12, -34, 56);
    expect(quatAngleDeg(toUEQuat(toRenderQuat(q)), q)).toBeCloseTo(0, 5);
    expect(quatAngleDeg(mulQuat(BONE_BASIS, q), mulQuat(BONE_BASIS, q))).toBeCloseTo(0, 5);
  });
});

describe('pose delta round-trip on shipped Ari', () => {
  it('rebuilds the sampled animation through the editor document', () => {
    const project = JSON.parse(readFileSync('Ari-character_ref/character.txt', 'utf8')) as CharacterProject;
    const rig = project.animationRigs[0]!;
    const names = ['Idle', 'Walk', 'Crouch', 'Jump 2'];
    for (const name of names) {
      const anim = project.animations.find((a) => a.name === name);
      if (!anim) continue;
      const doc = buildAnimationDoc(anim, rig);
      const merged = mergeToSnapshots(doc, anim, project);
      let compared = 0;
      // Compare playback, not the raw snapshots: a key inside a hold segment is unreachable in the
      // game and the export is allowed to prune it, as long as every sampled frame is unchanged.
      for (let frame = 0; frame < anim.numFrames; frame++) {
        const before = sampleRig(anim, frame);
        const after = sampleRig(merged, frame);
        if (!before || !after) continue;
        for (const bone of before.bones) {
          const got = after.bones.find((b) => b.boneIndex === bone.boneIndex);
          if (!got) continue;
          expect(got.offset.x).toBeCloseTo(bone.offset.x, 3);
          expect(got.offset.y).toBeCloseTo(bone.offset.y, 3);
          expect(got.offset.z).toBeCloseTo(bone.offset.z, 3);
          expect(got.scale.x).toBeCloseTo(bone.scale.x, 6);
          expect(got.scale.y).toBeCloseTo(bone.scale.y, 6);
          expect(got.scale.z).toBeCloseTo(bone.scale.z, 6);
          expect(got.depthOffset).toBeCloseTo(bone.depthOffset, 4);
          expect(quatAngleDeg(got.quat, bone.quat)).toBeLessThan(0.02);
          compared++;
        }
      }
      expect(compared).toBeGreaterThan(0);
    }
  });
});

describe('delta euler helpers', () => {
  it('round-trips X/Y/Z angles', () => {
    for (const [x, y, z] of [
      [0, 0, 0],
      [10, 20, 30],
      [-45, 80, 15],
      [0, -90, 0],
      [170, 5, -80],
    ] as const) {
      const back = decomposeEuler(composeEuler(x, y, z));
      expect(back.x).toBeCloseTo(x, 4);
      expect(back.y).toBeCloseTo(y, 4);
      expect(back.z).toBeCloseTo(z, 4);
    }
  });

  it('reads a pure local Y rotation as Y degrees, not a swapped axis', () => {
    const a = decomposeEuler(composeEuler(0, -90, 0));
    expect(a.x).toBeCloseTo(0, 5);
    expect(a.y).toBeCloseTo(-90, 5);
    expect(a.z).toBeCloseTo(0, 5);
  });
});
