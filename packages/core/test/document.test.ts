import { describe, expect, it } from 'vitest';
import { buildAnimationDoc, mergeToSnapshots, moveKeys } from '../src/document';
import type { Animation, CharacterProject } from '../src/format';

function makeProject(): CharacterProject {
  return {
    name: 'Test',
    versionNumber: '0.42',
    scale: 1,
    shieldScale: 1,
    globalCanvasScale: 1,
    globalCanvasOffsetX: 0,
    globalCanvasOffsetY: 0,
    globalCanvasOffsetZ: 0,
    animationGroups: [{ name: 'G', uniqueId: 0 }],
    animationRigs: [
      {
        uniqueId: 'AnimRig_0',
        name: 'Rig',
        outlineEnabled: false,
        bones: [
          { name: 'root', depth: 0, color: '1,1,1', length: 1, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, boneIndex: 0, parentIndex: -1 },
          { name: 'child', depth: 1, color: '1,1,1', length: 1, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, boneIndex: 1, parentIndex: 0 },
        ],
        bindTransformList: [
          { boneIndex: 0, x: 0, y: 0, z: 0, rotation: 0, tilt: 0, spin: 0, rotationQuat: { x: 0, y: 0, z: 0, w: 1 }, scaleX: 1, scaleY: 1, scaleZ: 1, applyScaleToChildren: true, depthOffset: 0, parentBoneIndex: -1 },
          { boneIndex: 1, x: 0, y: 1, z: 0, rotation: 0, tilt: 0, spin: 0, rotationQuat: { x: 0, y: 0, z: 0, w: 1 }, scaleX: 1, scaleY: 1, scaleZ: 1, applyScaleToChildren: true, depthOffset: 0, parentBoneIndex: 0 },
        ],
        animationRigLayers: [],
      },
    ],
    animations: [],
  };
}

function makeAnim(): Animation {
  return {
    uniqueId: 'A1',
    name: 'Idle',
    numFrames: 20,
    animationGroupUniqueId: 0,
    enabled: true,
    animationTimelines: [
      { timelineId: 1, timelineType: 'AnimationRig', name: 'Rig', enabledInGame: true, visibleInEditor: true, animationRigUniqueId: 'AnimRig_0', isEffectLayer: false },
    ],
    animationRigKeyframesDict_keys: [0, 5],
    animationRigKeyframesDict_timelineIds: [1, 1],
    animationRigKeyframesDict_values: [
      {
        contentList: [{
          animationRigUniqueId: 'AnimRig_0',
          layerFrameDatas: [],
          boneTransformList: [
            { boneIndex: 0, x: 0, y: 0, z: 0, rotation: 0, tilt: 0, spin: 0, rotationQuat: { x: 0, y: 0, z: 0, w: 1 }, scaleX: 1, scaleY: 1, scaleZ: 1, applyScaleToChildren: true, depthOffset: 0, parentBoneIndex: -1 },
            { boneIndex: 1, x: 1, y: 2, z: 0, rotation: 0, tilt: 0, spin: 0, rotationQuat: { x: 0, y: 0, z: 0, w: 1 }, scaleX: 1, scaleY: 1, scaleZ: 1, applyScaleToChildren: true, depthOffset: 0, parentBoneIndex: 0 },
          ],
        }],
        overrideCanvasScale: 1, overrideCanvasOffsetX: 0, overrideCanvasOffsetY: 0, overrideCanvasOffsetZ: 0, tweenDisabled: false,
      },
      {
        contentList: [{
          animationRigUniqueId: 'AnimRig_0',
          layerFrameDatas: [],
          boneTransformList: [
            { boneIndex: 0, x: 0, y: 0, z: 0, rotation: 0, tilt: 0, spin: 0, rotationQuat: { x: 0, y: 0, z: 0, w: 1 }, scaleX: 1, scaleY: 1, scaleZ: 1, applyScaleToChildren: true, depthOffset: 0, parentBoneIndex: -1 },
            { boneIndex: 1, x: 3, y: 4, z: 0, rotation: 0, tilt: 0, spin: 0, rotationQuat: { x: 0, y: 0, z: 0, w: 1 }, scaleX: 1, scaleY: 1, scaleZ: 1, applyScaleToChildren: true, depthOffset: 0, parentBoneIndex: 0 },
          ],
        }],
        overrideCanvasScale: 1, overrideCanvasOffsetX: 0, overrideCanvasOffsetY: 0, overrideCanvasOffsetZ: 0, tweenDisabled: false,
      },
    ],
  };
}

describe('document model', () => {
  it('moves a key by +3 frames and merge preserves value', () => {
    const project = makeProject();
    const anim = makeAnim();
    const doc = buildAnimationDoc(anim, project.animationRigs[0]);
    moveKeys(doc, [{ timelineId: 1, boneIndex: 1, frame: 5, channel: 'x' }], 3, 'overwrite');
    // also move y so the frame snapshot moves as a whole in our per-channel model? moveKeys moves specified channel only.
    moveKeys(doc, [{ timelineId: 1, boneIndex: 1, frame: 5, channel: 'y' }], 3, 'overwrite');

    const merged = mergeToSnapshots(doc, anim, project);
    expect(merged.animationRigKeyframesDict_keys).toContain(8);
    expect(merged.animationRigKeyframesDict_keys).not.toContain(5);
    const idx8 = merged.animationRigKeyframesDict_keys.indexOf(8);
    const v8 = merged.animationRigKeyframesDict_values[idx8]!.contentList[0]!.boneTransformList.find((b) => b.boneIndex === 1)!;
    expect(v8.x).toBeCloseTo(3, 6);
    expect(v8.y).toBeCloseTo(4, 6);
    // alignment
    expect(merged.animationRigKeyframesDict_keys.length).toBe(merged.animationRigKeyframesDict_timelineIds.length);
    expect(merged.animationRigKeyframesDict_keys.length).toBe(merged.animationRigKeyframesDict_values.length);
  });

  it('collapses unchanged duplicate frames', () => {
    const project = makeProject();
    const anim = makeAnim();
    // make frame 5 identical to frame 0
    anim.animationRigKeyframesDict_values[1] = JSON.parse(JSON.stringify(anim.animationRigKeyframesDict_values[0]));
    const doc = buildAnimationDoc(anim, project.animationRigs[0]);
    const merged = mergeToSnapshots(doc, anim, project);
    // frame 5 should be collapsed (same as previous emitted frame 0)
    expect(merged.animationRigKeyframesDict_keys).toEqual([0]);
  });
});