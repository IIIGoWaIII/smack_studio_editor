import * as THREE from 'three';
import type { FrameDraw, WorldBone } from '@smack/core';
import { rotate } from '@smack/core';
import { rigToWorld } from './stageCore';
import type { StageState } from './stageCore';

// Raw hex, converted per rebuild: a Color built at module load is converted with colour
// management still enabled, which made the markers render as dark blue against the unlit rig.
const BONE_COLOR_HEX = 0x7fd0ff;
const BONE_SELECTED_HEX = 0xffcc57;

export interface BonePickUserData {
  boneIndex: number;
}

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
  if (!showBones) return;

  const positions: number[] = [];
  const colors: number[] = [];
  const pointPositions: number[] = [];
  const pointColors: number[] = [];

  // Rebuild pick meshes pool
  // Remove extras
  while (state.bonePick.length > bones.length) {
    const m = state.bonePick.pop();
    if (m) {
      state.boneRoot.remove(m);
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  }

  for (let i = 0; i < bones.length; i++) {
    const bone = bones[i]!;
    const isSel = bone.boneIndex === selectedBone;
    const color = new THREE.Color().setHex(isSel ? BONE_SELECTED_HEX : BONE_COLOR_HEX, THREE.LinearSRGBColorSpace);
    const tip = boneTip(bone, zs);
    const head = rigToWorld(bone.world.x, bone.world.y, bone.world.z * zs);
    // line
    positions.push(head.x, head.y, head.z, tip.x, tip.y, tip.z);
    colors.push(color.r, color.g, color.b, color.r, color.g, color.b);
    // joint point
    pointPositions.push(head.x, head.y, head.z);
    pointColors.push(color.r, color.g, color.b);
    // tip point small as well
    pointPositions.push(tip.x, tip.y, tip.z);
    pointColors.push(color.r * 0.7, color.g * 0.7, color.b * 0.7);

    let pick = state.bonePick[i];
    if (!pick) {
      pick = new THREE.Mesh(
        new THREE.SphereGeometry(0.45, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthTest: false, depthWrite: false }),
      );
      pick.renderOrder = 10002;
      state.bonePick.push(pick);
      state.boneRoot.add(pick);
    }
    pick.position.copy(head);
    pick.visible = true;
    pick.userData.boneIndex = bone.boneIndex;
  }

  // hide unused (shouldn't happen after pop but safe)
  for (let i = bones.length; i < state.bonePick.length; i++) {
    state.bonePick[i]!.visible = false;
  }

  state.boneLines.geometry.dispose();
  const lineGeom = new THREE.BufferGeometry();
  lineGeom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  lineGeom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  state.boneLines.geometry = lineGeom;
  (state.boneLines.material as THREE.LineBasicMaterial).vertexColors = true;
  (state.boneLines.material as THREE.LineBasicMaterial).needsUpdate = true;

  state.bonePoints.geometry.dispose();
  const pointGeom = new THREE.BufferGeometry();
  pointGeom.setAttribute('position', new THREE.Float32BufferAttribute(pointPositions, 3));
  pointGeom.setAttribute('color', new THREE.Float32BufferAttribute(pointColors, 3));
  state.bonePoints.geometry = pointGeom;
  (state.bonePoints.material as THREE.PointsMaterial).vertexColors = true;
  (state.bonePoints.material as THREE.PointsMaterial).needsUpdate = true;

  // Blender-style selection gizmo: head sphere, tapered body, tail sphere and a direction
  // arrow along the chain (the reference in the task shows head/tail plus chain direction).
  for (const child of [...state.boneDirection.children]) {
    state.boneDirection.remove(child);
    const mesh = child as THREE.Mesh;
    mesh.geometry?.dispose();
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
    else mat?.dispose();
  }
  const selected = bones.find((b) => b.boneIndex === selectedBone);
  if (selected) {
    const tip = boneTip(selected, zs);
    const head = rigToWorld(selected.world.x, selected.world.y, selected.world.z * zs);
    const dir = tip.clone().sub(head);
    const len = Math.max(1e-4, dir.length());
    dir.normalize();
    const mat = new THREE.MeshBasicMaterial({ color: 0xffcc57, depthTest: false, transparent: true, opacity: 0.95 });
    const headBall = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 12), mat);
    headBall.position.copy(head);
    headBall.renderOrder = 10005;
    const tailBall = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 12), mat);
    tailBall.position.copy(tip);
    tailBall.renderOrder = 10005;
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.11, len, 12), mat);
    // Cone points along +Y by default; orient it from head to tail.
    body.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    body.position.copy(head.clone().add(dir.clone().multiplyScalar(len / 2)));
    body.renderOrder = 10005;
    const arrow = new THREE.ArrowHelper(dir, tip, Math.min(1.6, len * 0.8 + 0.5), 0xffcc57, 0.22, 0.12);
    arrow.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.material) {
        const mm = m.material as THREE.Material;
        mm.depthTest = false;
        mm.transparent = true;
      }
      m.renderOrder = 10006;
    });
    state.boneDirection.add(headBall, tailBall, body, arrow);
  }
}

export function pickBone(state: StageState, clientX: number, clientY: number): number | null {
  const rect = state.renderer.domElement.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const x = ((clientX - rect.left) / rect.width) * 2 - 1;
  const y = -(((clientY - rect.top) / rect.height) * 2 - 1);
  state.pointer.set(x, y);
  const cam = state.mode === '3d' ? state.persp : state.ortho;
  state.raycaster.setFromCamera(state.pointer, cam);
  // Make picking a bit forgiving for points
  state.raycaster.params.Points = { threshold: 0.8 };
  const hits = state.raycaster.intersectObjects(state.bonePick.filter((m) => m.visible), false);
  const hit = hits[0];
  if (!hit) return null;
  const idx = hit.object.userData.boneIndex;
  return typeof idx === 'number' ? idx : null;
}

