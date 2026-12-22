import * as THREE from 'three';
import type { FrameDraw, WorldBone } from '@smack/core';
import { rotate } from '@smack/core';
import { rigToWorld } from './stageCore';
import type { StageState } from './stageCore';

const BONE_COLOR_HEX = 0xc3d4de;
const BONE_SELECTED_HEX = 0xff564c;

function boneTip(bone: WorldBone, zScale: number): THREE.Vector3 {
  const tip = rotate(bone.worldQuat, { x: bone.length, y: 0, z: 0 });
  return rigToWorld(bone.world.x + tip.x, bone.world.y + tip.y, (bone.world.z + tip.z) * zScale);
}

export function rebuildBones(
  state: StageState,
  draw: FrameDraw | null,
  showBones: boolean,
  selectedBone: number | null,
): void {
  const bones = draw?.bones ?? [];
  // The overlay has to follow the same depth scaling as the sprites, or the markers drift off the
  // art in the tilted views.
  const zs = state.depthScale * state.depthAutoScale;
  state.boneRoot.visible = showBones;
  state.boneSegments = showBones ? bones.map(bone => ({
    boneIndex: bone.boneIndex,
    head: rigToWorld(bone.world.x, bone.world.y, bone.world.z * zs),
    tail: boneTip(bone, zs),
    color: new THREE.Color().setHex(
      bone.boneIndex === selectedBone ? BONE_SELECTED_HEX : BONE_COLOR_HEX,
      THREE.LinearSRGBColorSpace,
    ),
  })) : [];
}

/** Pick the visible blade in screen pixels. A foreground limb's invisible
 * hit sphere must never intercept a click directly on the hip joint. */
export function pickBone(state: StageState, clientX: number, clientY: number): number | null {
  const rect = state.renderer.domElement.getBoundingClientRect();
  if (!state.boneRoot.visible || !rect.width || !rect.height) return null;
  const camera = state.mode === '3d' ? state.persp : state.ortho;
  const point = new THREE.Vector2(clientX - rect.left, clientY - rect.top);
  const project = (v: THREE.Vector3) => {
    const p = v.clone().project(camera);
    return new THREE.Vector2((p.x + 1) * rect.width / 2, (1 - p.y) * rect.height / 2);
  };
  let best = 10;
  let picked: number | null = null;
  for (const bone of state.boneSegments) {
    const start = project(bone.head);
    const line = project(bone.tail).sub(start);
    const t = THREE.MathUtils.clamp(point.clone().sub(start).dot(line) / Math.max(line.lengthSq(), 1e-8), 0, 1);
    const distance = Math.min(point.distanceTo(start), point.distanceTo(start.addScaledVector(line, t)) + 3);
    if (distance < best) {
      best = distance;
      picked = bone.boneIndex;
    }
  }
  return picked;
}
