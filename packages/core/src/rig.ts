import type { Animation, AnimationRig, BoneTransform, LayerConfig, RigKeyContent, RigLayer } from './format';

export const DEG = Math.PI / 180;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

// The rig is authored in screen space (x right, y up) but the game stores rotations
// as 3D quaternions in UE axes where Y is the view axis: Y is the in-plane rotation,
// X is tilt and Z is spin. Move them into render axes (x right, y up, z towards the
// viewer) and flip the in-plane sign, which the authored data has inverted.
export function toRenderQuat(q: { x: number; y: number; z: number; w: number }): Quat {
  return normalizeQuat({ x: q.x, y: q.z, z: -q.y, w: q.w });
}

export function normalizeQuat(q: Quat): Quat {
  const len = Math.hypot(q.x, q.y, q.z, q.w) || 1;
  return { x: q.x / len, y: q.y / len, z: q.z / len, w: q.w / len };
}

export function mulQuat(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

export function conjQuat(q: Quat): Quat {
  return { x: -q.x, y: -q.y, z: -q.z, w: q.w };
}

export function rotate(q: Quat, v: Vec3): Vec3 {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * tx + (q.y * tz - q.z * ty),
    y: v.y + q.w * ty + (q.z * tx - q.x * tz),
    z: v.z + q.w * tz + (q.x * ty - q.y * tx),
  };
}

export function slerpQuat(a: Quat, b: Quat, t: number): Quat {
  let cos = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
  let bx = b.x;
  let by = b.y;
  let bz = b.z;
  let bw = b.w;
  if (cos < 0) {
    cos = -cos;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }
  if (cos > 0.9995) {
    return normalizeQuat({
      x: a.x + (bx - a.x) * t,
      y: a.y + (by - a.y) * t,
      z: a.z + (bz - a.z) * t,
      w: a.w + (bw - a.w) * t,
    });
  }
  const theta = Math.acos(cos);
  const sin = Math.sin(theta);
  const wa = Math.sin((1 - t) * theta) / sin;
  const wb = Math.sin(t * theta) / sin;
  return normalizeQuat({ x: a.x * wa + bx * wb, y: a.y * wa + by * wb, z: a.z * wa + bz * wb, w: a.w * wa + bw * wb });
}

/** The in-plane part of a rotation, for UI readouts only. */
export function inPlaneDegrees(q: Quat): number {
  return (2 * Math.atan2(q.z, q.w)) / DEG;
}

export interface BonePose {
  boneIndex: number;
  offset: Vec3;
  quat: Quat;
  scale: Vec3;
  depthOffset: number;
}

export interface WorldBone extends BonePose {
  name: string;
  parentIndex: number;
  length: number;
  world: Vec3;
  worldQuat: Quat;
}

export interface LayerFrameDataView {
  enabled: boolean;
  selectedConfigId: number;
  configState: string;
  rotationMode: string;
}

export interface RigSample {
  frame: number;
  content: RigKeyContent;
  bones: BonePose[];
  layers: Map<string, LayerFrameDataView>;
}

export function keyframeFrames(anim: Animation): number[] {
  return [...anim.animationRigKeyframesDict_keys].sort((a, b) => a - b);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpVec(a: Vec3, b: Vec3, t: number): Vec3 {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) };
}

export function transformToPose(t: BoneTransform): BonePose {
  return {
    boneIndex: t.boneIndex,
    offset: { x: t.x, y: t.y, z: t.z },
    quat: toRenderQuat(t.rotationQuat),
    scale: { x: t.scaleX, y: t.scaleY, z: t.scaleZ },
    depthOffset: t.depthOffset,
  };
}

function lerpPose(a: BonePose, b: BonePose, t: number): BonePose {
  return {
    boneIndex: a.boneIndex,
    offset: lerpVec(a.offset, b.offset, t),
    quat: slerpQuat(a.quat, b.quat, t),
    scale: lerpVec(a.scale, b.scale, t),
    depthOffset: lerp(a.depthOffset, b.depthOffset, t),
  };
}

function layerFrameDataMap(content: RigKeyContent): Map<string, LayerFrameDataView> {
  const out = new Map<string, LayerFrameDataView>();
  for (const fd of content.layerFrameDatas) {
    out.set(fd.layerUniqueId, {
      enabled: fd.enabled,
      selectedConfigId: fd.activeConfigUniqueId,
      configState: fd.layerConfigState,
      rotationMode: fd.layerRotationMode,
    });
  }
  return out;
}

export interface SampleOptions {
  tween?: boolean;
}

export function sampleRig(anim: Animation, frame: number, opts: SampleOptions = {}): RigSample | null {
  const keys = anim.animationRigKeyframesDict_keys;
  if (!keys.length) return null;
  const values = anim.animationRigKeyframesDict_values;
  const order = keys.map((f, i) => ({ f, i })).sort((a, b) => a.f - b.f);

  let prev = order[0]!;
  let next = order[order.length - 1]!;
  let exact = false;
  for (const cur of order) {
    if (cur.f === frame) {
      prev = cur;
      next = cur;
      exact = true;
      break;
    }
    if (cur.f < frame) prev = cur;
    if (cur.f > frame) {
      next = cur;
      break;
    }
  }

  const prevContent = values[prev.i]?.contentList[0];
  if (!prevContent) return null;
  const nextContent = values[next.i]?.contentList[0];
  const nextValue = values[next.i];

  const stepTime = exact || !nextContent || next.f <= prev.f || opts.tween === false || nextValue?.tweenDisabled;
  if (stepTime) {
    return {
      frame,
      content: prevContent,
      bones: prevContent.boneTransformList.map(transformToPose),
      layers: layerFrameDataMap(prevContent),
    };
  }

  const t = (frame - prev.f) / (next.f - prev.f);
  const byBone = new Map(nextContent.boneTransformList.map((bt) => [bt.boneIndex, bt]));
  const bones = prevContent.boneTransformList.map((bt) => {
    const other = byBone.get(bt.boneIndex);
    const a = transformToPose(bt);
    return other ? lerpPose(a, transformToPose(other), t) : a;
  });
  return {
    frame,
    content: prevContent,
    bones,
    layers: layerFrameDataMap(t < 0.5 ? prevContent : nextContent),
  };
}

export interface SkeletonOptions {
  /** Children start at the parent bone's tip instead of the parent's origin. */
  parentTip: boolean;
}

/**
 * Resolve every bone's world transform.
 *
 * Evaluation order must be topological (parent before child). `bone.depth` is the front/back value
 * used for drawing, not a hierarchy level: sorting by it visited children first for the template
 * rigs (Spry, Buster, Cora, Dagen, Granite, Kaien), and a child whose parent was not resolved yet
 * silently fell back to origin + identity, which scattered its layers 30-40 px from where the game
 * puts them. Cycles are broken by the visited guard.
 */
export function computeSkeleton(
  rig: AnimationRig,
  poses: BonePose[],
  opts: SkeletonOptions,
): Map<number, WorldBone> {
  const byIndex = new Map(rig.bones.map((b) => [b.boneIndex, b]));
  const poseByBone = new Map(poses.map((p) => [p.boneIndex, p]));
  const world = new Map<number, WorldBone>();

  const resolve = (bone: (typeof rig.bones)[number], depthGuard: number): void => {
    if (world.has(bone.boneIndex) || depthGuard > rig.bones.length + 1) return;
    const pose = poseByBone.get(bone.boneIndex);
    if (!pose) return;
    const parentBone = byIndex.get(bone.parentIndex);
    if (parentBone && !world.has(parentBone.boneIndex)) resolve(parentBone, depthGuard + 1);
    const parent = world.get(bone.parentIndex);
    const parentQuat = parent?.worldQuat ?? { x: 0, y: 0, z: 0, w: 1 };
    const base = parent?.world ?? { x: 0, y: 0, z: 0 };
    const parentLength = opts.parentTip ? byIndex.get(bone.parentIndex)?.length ?? 0 : 0;

    const local = { x: pose.offset.x + parentLength, y: pose.offset.y, z: pose.offset.z };
    const moved = rotate(parentQuat, local);
    world.set(bone.boneIndex, {
      ...pose,
      name: bone.name,
      parentIndex: bone.parentIndex,
      length: bone.length,
      world: { x: base.x + moved.x, y: base.y + moved.y, z: base.z + moved.z },
      worldQuat: normalizeQuat(mulQuat(parentQuat, pose.quat)),
    });
  };

  for (const bone of rig.bones) resolve(bone, 0);
  return world;
}

export interface LayerSprite {
  layerId: string;
  layerName: string;
  boneIndex: number;
  config: LayerConfig;
  configIndex: number;
}

export function resolveLayerSprite(layer: RigLayer, view: LayerFrameDataView | undefined): LayerSprite | null {
  const list = layer.configurationList;
  if (!list.length) return null;
  let configIndex = 0;
  if (view && view.configState === 'LAYERCONFIGSTATE_SelectedConfig') {
    const found = list.findIndex((c) => c.uniqueId === view.selectedConfigId);
    if (found >= 0) configIndex = found;
  }
  const config = list[configIndex]!;
  const boneIndex = config.boneIndices[0];
  if (boneIndex === undefined) return null;
  return { layerId: layer.uniqueId, layerName: layer.name, boneIndex, config, configIndex };
}


/**
 * The shipped rig stores one quaternion plus a redundant euler triple. The editor's rotation
 * modes map to UE axes: roll (in-plane) about Y, pitch (tilt) about X, yaw (spin) about Z, and
 * UE composes rotators as Rz(yaw) * Ry(roll) * Rx(pitch). These helpers let the UI edit tilt and
 * spin without losing the other two angles.
 */
export function composeUE(tiltDeg: number, rollDeg: number, spinDeg: number): Quat {
  const half = (d: number): number => (d * DEG) / 2;
  const qx = { x: Math.sin(half(tiltDeg)), y: 0, z: 0, w: Math.cos(half(tiltDeg)) };
  const qy = { x: 0, y: Math.sin(half(rollDeg)), z: 0, w: Math.cos(half(rollDeg)) };
  const qz = { x: 0, y: 0, z: Math.sin(half(spinDeg)), w: Math.cos(half(spinDeg)) };
  return normalizeQuat(mulQuat(mulQuat(qz, qy), qx));
}

/** Decompose a render-space quaternion back to UE tilt/roll/spin degrees. */
export function decomposeUE(render: Quat): { tilt: number; roll: number; spin: number } {
  // Render axes were produced by (x, z, -y); invert that mapping first.
  const q = normalizeQuat({ x: render.x, y: -render.z, z: render.y, w: render.w });
  const sinp = 2 * (q.w * q.x + q.y * q.z);
  const pitch = Math.asin(Math.max(-1, Math.min(1, sinp)));
  const roll = Math.atan2(2 * (q.w * q.y - q.z * q.x), 1 - 2 * (q.x * q.x + q.y * q.y));
  const yaw = Math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z));
  return { tilt: pitch / DEG, roll: roll / DEG, spin: yaw / DEG };
}
