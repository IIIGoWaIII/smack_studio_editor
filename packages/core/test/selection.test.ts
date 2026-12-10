import { describe, expect, it } from 'vitest';
import {
  nearestConfigIndex,
  quatAngleDeg,
  resolveLayerSprite,
  sampleRig,
} from '../src/rig';
import { projectedBasis, spriteAnchorY } from '../src/scene';
import type { Animation, LayerConfig, RigLayer, SerializedMatrix } from '../src/format';

/** Identity rotation matrix in the shipped column layout. */
const IDENTITY: SerializedMatrix = {
  xPlane: { w: 0, x: 1, y: 0, z: 0 },
  yPlane: { w: 0, x: 0, y: 1, z: 0 },
  zPlane: { w: 0, x: 0, y: 0, z: 1 },
  wPlane: { w: 1, x: 0, y: 0, z: 0 },
};

/** 180 degrees about X, in the same layout. */
const HALF_TURN: SerializedMatrix = {
  xPlane: { w: 0, x: 1, y: 0, z: 0 },
  yPlane: { w: 0, x: 0, y: -1, z: 0 },
  zPlane: { w: 0, x: 0, y: 0, z: -1 },
  wPlane: { w: 1, x: 0, y: 0, z: 0 },
};

function config(uniqueId: number, bind?: SerializedMatrix): LayerConfig {
  return {
    name: bind === HALF_TURN ? 'back' : 'front',
    uniqueId,
    boundState: true,
    boneIndices: [1],
    boneCenterOfRotationFractionXs: [0.5],
    boneCenterOfRotationFractionYs: [0.5],
    boneRotations: [0],
    boneTilts: [0],
    boneSpins: [0],
    maxDepthFront: 0,
    maxDepthBack: 0,
    bindRotationMatrices: bind ? [bind] : undefined,
  };
}

function layer(configs: LayerConfig[]): RigLayer {
  return { uniqueId: 'LayerX', name: 'head', enabled: true, configurationList: configs };
}

describe('LAYERCONFIGSTATE_NearestConfig', () => {
  const twoSided = layer([config(0, IDENTITY), config(12, HALF_TURN)]);

  it('picks the config whose authored orientation matches the posed bone', () => {
    const facing = { x: 0, y: 0, z: 0, w: 1 };
    expect(nearestConfigIndex(twoSided, facing)).toBe(0);

    // A bone turned most of the way round must draw the "back" art, not config 0.
    // Buster's head is authored this way (six configs 45 degrees apart) and no frame ever selects
    // them explicitly, so NearestConfig is the only path to them.
    const turned = { x: 0.9848, y: 0, z: 0, w: -0.1736 }; // ~180 deg about X
    expect(nearestConfigIndex(twoSided, turned)).toBe(1);
  });

  it('keeps index 0 when the configs are expression variants with the same orientation', () => {
    // Spry's Head is "" and "closedEyes": identical bind orientation, so the tiny float difference
    // must not flip the drawing (that cost 1.1 points of silhouette IoU on Side B@0).
    const same = layer([config(3), config(21)]);
    const anyPose = { x: 0.3, y: 0.4, z: 0.5, w: 0.7 };
    expect(nearestConfigIndex(same, anyPose)).toBe(0);
  });

  it('falls back to index 0 when there is nothing to match against', () => {
    expect(nearestConfigIndex(twoSided, undefined)).toBe(0);
    expect(nearestConfigIndex(layer([config(0, IDENTITY), config(1)]), undefined)).toBe(0);
    expect(nearestConfigIndex(layer([config(0)]), { x: 1, y: 0, z: 0, w: 0 })).toBe(0);
  });

  it('resolves through resolveLayerSprite and agrees with an explicit selection', () => {
    const view = {
      enabled: true,
      selectedConfigId: 12,
      configState: 'LAYERCONFIGSTATE_SelectedConfig',
      rotationMode: 'LAYERCONFIGROTATION_Full',
    };
    expect(resolveLayerSprite(twoSided, view, { x: 0, y: 0, z: 0, w: 1 })?.configIndex).toBe(1);

    const nearest = { ...view, configState: 'LAYERCONFIGSTATE_NearestConfig' };
    const turned = { x: 0.9848, y: 0, z: 0, w: -0.1736 };
    expect(resolveLayerSprite(twoSided, nearest, turned)?.configIndex).toBe(1);
  });

  it('measures orientation distance sign-free', () => {    const q = { x: 0.7071, y: 0, z: 0, w: 0.7071 };
    expect(quatAngleDeg(q, q)).toBeCloseTo(0, 3);
    expect(quatAngleDeg(q, { x: -q.x, y: -q.y, z: -q.z, w: -q.w })).toBeCloseTo(0, 3);
    expect(quatAngleDeg({ x: 0, y: 0, z: 0, w: 1 }, q)).toBeCloseTo(90, 1);
  });
});

describe('projected card basis (LAYER_ROTATION_SOURCE jacobian)', () => {
  const id = { x: 0, y: 0, z: 0, w: 1 };

  it('is the identity when the card faces the camera', () => {
    const b = projectedBasis(id);
    expect(b.degrees).toBeCloseTo(0, 6);
    expect(b.sx).toBeCloseTo(1, 6);
    expect(b.sy).toBeCloseTo(1, 6);
  });

  it('foreshortens height by cos(tilt) and keeps width', () => {
    // 60 degrees about X: the card turns away from the camera, so its height halves and its width
    // is untouched. This is the single-axis case the approximation is exact for.
    const half = (60 * Math.PI) / 360;
    const b = projectedBasis({ x: Math.sin(half), y: 0, z: 0, w: Math.cos(half) });
    expect(b.sx).toBeCloseTo(1, 3);
    expect(b.sy).toBeCloseTo(0.5, 3);
  });

  it('is a pure rotation when the card spins in plane', () => {
    const half = (90 * Math.PI) / 360;
    const b = projectedBasis({ x: 0, y: 0, z: Math.sin(half), w: Math.cos(half) });
    expect(b.degrees).toBeCloseTo(90, 3);
    expect(b.sx).toBeCloseTo(1, 3);
    expect(b.sy).toBeCloseTo(1, 3);
  });

  it('never collapses a card to nothing', () => {
    const edgeOn = { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }; // 90 degrees about X
    expect(projectedBasis(edgeOn).sy).toBeGreaterThanOrEqual(0.05);
  });
});

describe('sprite anchor rule (SPRITE_PLACEMENT auto)', () => {
  it('uses the authored top-down reading when it lands above the canvas centre', () => {
    // Katsuro Up strong@0 and Lotus Idle@0: top-down puts the cell at 81 and 95, both above 128.
    expect(spriteAnchorY({ packedTopLeftYOffset: 33 }, 96)).toBe(81);
    expect(spriteAnchorY({ packedTopLeftYOffset: 87 }, 16)).toBe(95);
  });

  it('flips when the top-down reading lands below the canvas centre', () => {
    // Eben & Flo Side strong@10 authors offsetY 123 with a 122-tall cell: top-down centre 184 is
    // below the canvas centre, so the offset was authored bottom-up. Flipping recovers the cell and
    // the frame goes 17.9 -> 42.8 IoU against the game's bake.
    expect(spriteAnchorY({ packedTopLeftYOffset: 123 }, 122)).toBe(72);
    expect(spriteAnchorY({ packedTopLeftYOffset: 129 }, 117)).toBe(68.5);
  });

  it('honours an explicit mode when one is passed', () => {
    expect(spriteAnchorY({ packedTopLeftYOffset: 123 }, 122, 'top')).toBe(184);
    expect(spriteAnchorY({ packedTopLeftYOffset: 123 }, 122, 'flip')).toBe(72);
    expect(spriteAnchorY({ packedTopLeftYOffset: 123 }, 122, 'center')).toBe(128);
    expect(spriteAnchorY({ packedTopLeftYOffset: 123 }, 122, 'feet')).toBe(5);
  });
});

describe('sampleRig frame selection', () => {
  function anim(frames: number[], xs: number[]): Animation {
    return {
      uniqueId: 'A',
      name: 'Test',
      numFrames: 10,
      animationGroupUniqueId: 0,
      enabled: true,
      animationTimelines: [],
      animationRigKeyframesDict_keys: frames,
      animationRigKeyframesDict_timelineIds: frames.map(() => 0),
      animationRigKeyframesDict_values: xs.map((x) => ({
        contentList: [
          {
            animationRigUniqueId: 'R',
            layerFrameDatas: [],
            boneTransformList: [
              {
                boneIndex: 25,
                x,
                y: 0,
                z: 0,
                rotation: 0,
                tilt: 0,
                spin: 0,
                rotationQuat: { x: 0, y: 0, z: 0, w: 1 },
                scaleX: 1,
                scaleY: 1,
                scaleZ: 1,
                applyScaleToChildren: false,
                depthOffset: 0,
                parentBoneIndex: -1,
              },
            ],
          },
        ],
        overrideCanvasScale: 1,
        overrideCanvasOffsetX: 0,
        overrideCanvasOffsetY: 0,
        overrideCanvasOffsetZ: 0,
        tweenDisabled: false,
      })),
    } as unknown as Animation;
  }

  it('keeps the first entry when the dict holds the same frame twice', () => {
    // Katsuro Walk@99 is the real case: two entries, 1.5 rig units apart. The first one is the
    // closer of the two against the game's own bake, so the choice is pinned here.
    const a = anim([99, 99], [2.2038, 3.7035]);
    const sample = sampleRig(a, 99);
    expect(sample?.bones[0]?.offset.x).toBeCloseTo(2.2038, 3);
  });

  it('holds discrete layer state until the next key instead of flipping at the midpoint', () => {
    const a = anim([0, 10], [0, 10]);
    const sample = sampleRig(a, 6);
    // Bone transforms still tween; only the discrete layer state steps at the key.
    expect(sample?.bones[0]?.offset.x).toBeCloseTo(6, 5);
    expect(sample?.content).toBe(a.animationRigKeyframesDict_values[0]!.contentList[0]);
  });
});
