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

/** Inverse of `toRenderQuat`: a render-space quaternion in the file's UE axes. */
export function toUEQuat(q: Quat): Quat {
  return normalizeQuat({ x: q.x, y: -q.z, z: q.y, w: q.w });
}

/**
 * Blender's bone basis in the editor.
 *
 * Smack Studio's native bone frame points along +X (the blade). Blender's bone-local frame points
 * along +Y. Rotating -90 degrees about render Z maps +Y onto +X, so the editor can store pose
 * channels in a frame where Y is the twist/length axis and X/Z are perpendicular, exactly like
 * Blender Pose Mode, while the file keeps its native +X convention.
 */
export const BONE_BASIS: Quat = { x: 0, y: 0, z: -Math.SQRT1_2, w: Math.SQRT1_2 };

/** The bone's rest frame with Blender axes: +Y head to tail, in parent-local space. */
export function bindFrameQuat(bind: Pick<BoneTransform, 'rotationQuat'>): Quat {
  return normalizeQuat(mulQuat(toRenderQuat(bind.rotationQuat), BONE_BASIS));
}

/** The bind entry the editor uses for delta math; a zero bind keeps rigs without one reversible. */
export function bindForBone(rig: AnimationRig | undefined, boneIndex: number): BoneTransform {
  const bind = rig?.bindTransformList.find((t) => t.boneIndex === boneIndex);
  if (bind) return bind;
  return {
    boneIndex,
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
    parentBoneIndex: -1,
  };
}

/** An absolute pose whose quaternion is in render axes (already converted from the file). */
export interface RenderPose {
  x: number;
  y: number;
  z: number;
  quat: Quat;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  depthOffset: number;
}

/**
 * Pose channels as stored by the editor: deltas from the bind pose, in the bone's rest frame.
 * Zero position, identity rotation and unit scale at rest, exactly like Blender Pose Mode.
 */
export interface BoneDelta {
  x: number;
  y: number;
  z: number;
  quat: Quat;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  depthOffset: number;
}

/**
 * Absolute render-space pose -> editor delta.
 *
 * `parentLocalPos = bind.pos + R(bind.quat * B) * deltaPos`, and
 * `parentLocalQuat = bind.quat * B * deltaQuat * conj(B)`. Both are inverted here, so import and
 * export are lossless: feeding the result through `deltaToLocalPose` returns the input.
 */
export function renderPoseToDelta(bind: BoneTransform, pose: RenderPose): BoneDelta {
  const frame = bindFrameQuat(bind);
  const offset = rotate(conjQuat(frame), { x: pose.x - bind.x, y: pose.y - bind.y, z: pose.z - bind.z });
  const poseQ = normalizeQuat(pose.quat);
  const deltaQ = normalizeQuat(
    mulQuat(conjQuat(BONE_BASIS), mulQuat(conjQuat(toRenderQuat(bind.rotationQuat)), mulQuat(poseQ, BONE_BASIS))),
  );
  return {
    x: offset.x,
    y: offset.y,
    z: offset.z,
    quat: deltaQ,
    scaleX: pose.scaleX,
    scaleY: pose.scaleY,
    scaleZ: pose.scaleZ,
    depthOffset: pose.depthOffset,
  };
}

/** File snapshot (UE quaternion) -> editor delta. */
export function snapshotToDelta(bind: BoneTransform, snapshot: BoneTransform): BoneDelta {
  return renderPoseToDelta(bind, {
    x: snapshot.x,
    y: snapshot.y,
    z: snapshot.z,
    quat: toRenderQuat(snapshot.rotationQuat),
    scaleX: snapshot.scaleX,
    scaleY: snapshot.scaleY,
    scaleZ: snapshot.scaleZ,
    depthOffset: snapshot.depthOffset,
  });
}

/** Editor delta -> absolute parent-local pose in render axes. Convert the quaternion at export. */
export function deltaToLocalPose(bind: BoneTransform, delta: BoneDelta): RenderPose {
  const frame = bindFrameQuat(bind);
  const offset = rotate(frame, { x: delta.x, y: delta.y, z: delta.z });
  const localQ = normalizeQuat(
    mulQuat(toRenderQuat(bind.rotationQuat), mulQuat(BONE_BASIS, mulQuat(delta.quat, conjQuat(BONE_BASIS)))),
  );
  return {
    x: bind.x + offset.x,
    y: bind.y + offset.y,
    z: bind.z + offset.z,
    quat: localQ,
    scaleX: delta.scaleX,
    scaleY: delta.scaleY,
    scaleZ: delta.scaleZ,
    depthOffset: delta.depthOffset,
  };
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

/** Rotation matrix -> quaternion (Shepperd's method). Column-major 3x3 rows. */
function quatFromMatrix(m: number[][]): Quat {
  const m00 = m[0]![0]!;
  const m01 = m[0]![1]!;
  const m02 = m[0]![2]!;
  const m10 = m[1]![0]!;
  const m11 = m[1]![1]!;
  const m12 = m[1]![2]!;
  const m20 = m[2]![0]!;
  const m21 = m[2]![1]!;
  const m22 = m[2]![2]!;
  const trace = m00 + m11 + m22;
  let q: Quat;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2;
    q = { w: 0.25 * s, x: (m21 - m12) / s, y: (m02 - m20) / s, z: (m10 - m01) / s };
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    q = { w: (m21 - m12) / s, x: 0.25 * s, y: (m01 + m10) / s, z: (m02 + m20) / s };
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    q = { w: (m02 - m20) / s, x: (m01 + m10) / s, y: 0.25 * s, z: (m12 + m21) / s };
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    q = { w: (m10 - m01) / s, x: (m02 + m20) / s, y: (m12 + m21) / s, z: 0.25 * s };
  }
  return normalizeQuat(q);
}

/**
 * A config's authored bind orientation, in render axes.
 *
 * `bindRotationMatrices[0]` is the bound bone's world bind rotation, stored as four columns
 * (xPlane/yPlane/zPlane/wPlane). This is the only per-config field that distinguishes a layer's
 * drawings: Buster's head configs are the same art at "", 65, "Straight on", 135, "back" and
 * "side", 45 degrees apart, and no frame ever selects them explicitly.
 */
export function configBindQuat(config: LayerConfig): Quat | null {
  const b = config.bindRotationMatrices?.[0];
  if (!b) return null;
  const m = [
    [b.xPlane.x, b.yPlane.x, b.zPlane.x],
    [b.xPlane.y, b.yPlane.y, b.zPlane.y],
    [b.xPlane.z, b.yPlane.z, b.zPlane.z],
  ];
  return toRenderQuat(quatFromMatrix(m));
}

/** Angle between two orientations in degrees, sign-free (q and -q are the same rotation). */
export function quatAngleDeg(a: Quat, b: Quat): number {
  const an = normalizeQuat(a);
  const bn = normalizeQuat(b);
  const dot = Math.abs(an.x * bn.x + an.y * bn.y + an.z * bn.z + an.w * bn.w);
  return (2 * Math.acos(Math.min(1, dot))) / DEG;
}

/**
 * How much closer a config must be before it replaces index 0.
 *
 * Most multi-config layers are *expression* variants with an identical bind orientation (Spry's
 * Head is "" and "closedEyes"; Ari's head is "Front on"/"Wink"). Their angles differ only by float
 * noise, and without a margin that noise flips the drawing: Spry `Side B`@0 drew `closedEyes`
 * (cfg0 and cfg1 both 103.97 degrees) and lost 1.1 points of silhouette IoU. A real orientation
 * change is a rotation of tens of degrees - Buster's head goes 168.5 -> 35.9 across its six
 * configs - so 1 degree separates the two cases cleanly.
 */
const NEAREST_TIE_MARGIN_DEG = 1;

/**
 * The config `LAYERCONFIGSTATE_NearestConfig` draws: the one whose authored bind orientation is
 * closest to the posed bone, with index 0 winning ties.
 *
 * Validated against the shipped data: on the 7,926 layer-frames whose config the author *did*
 * select explicitly, this rule reproduces their choice 99.1% of the time (7,857/7,926). It only
 * differs from index 0 where a layer really has distinct orientations, and there it matters a lot:
 * Buster's head turns up to 180 degrees, so config 0 is the wrong drawing by up to 133 degrees in
 * `Down strong`, `Ultra`, `Shield broken`, `Get up` and `Parry` (1,269 layer-frames switch by >5
 * degrees, 4.1% of all NearestConfig frames).
 */
export function nearestConfigIndex(layer: RigLayer, boneQuat: Quat | undefined): number {
  const list = layer.configurationList;
  if (!boneQuat || list.length < 2) return 0;
  const first = configBindQuat(list[0]!);
  if (!first) return 0;
  let best = 0;
  let bestAngle = quatAngleDeg(boneQuat, first);
  for (let i = 1; i < list.length; i++) {
    const q = configBindQuat(list[i]!);
    if (!q) continue;
    const angle = quatAngleDeg(boneQuat, q);
    if (angle < bestAngle - NEAREST_TIE_MARGIN_DEG) {
      bestAngle = angle;
      best = i;
    }
  }
  return best;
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
  /**
   * Per-frame canvas transform from the rig keyframe, active only when the owning AnimationRig
   * timeline opts in (`overrideGlobalCanvasSettings`). Recorded for the tilted views: the flat 2D
   * bake does not move when these animate (Katsuro Walk 392 -> 220 leaves the baked anchor fixed,
   * and Spry `Side B`@75 authors scale 0.4 / offsetY 240 while its bake matches our unscaled
   * composite at IoU 90.8%), so this must never be applied to the 2D composite.
   */
  canvas: { active: boolean; scale: number; x: number; y: number; z: number; tweenDisabled: boolean };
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
  // The rig dict also stores entries for other timelines: Ari and Katsuro `Jump 2` frame 0 both have
  // a full rig pose filed under timeline id 2 (PlayerHitbox "Hurtboxes") *before* the AnimationRig
  // entry, and the two poses differ by up to 0.87 rig units. Drop entries filed under a known
  // non-rig timeline. The timeline-id array is not always paired with the keys (Antagon Walk has 33
  // keys and 42 ids), so this filters by id where one exists instead of trusting the lengths.
  const tids = anim.animationRigKeyframesDict_timelineIds ?? [];
  const primaryRigId = (anim.animationTimelines ?? []).find((t) => t.timelineType === 'AnimationRig')?.timelineId;
  const allEntries = keys.map((f, i) => ({ f, i }));
  // Entries filed under any other timeline are not this rig's bones. That includes known hitbox
  // tracks and stale ids that no timeline declares (Katsuro Walk@99 has a second entry under id 5).
  const filtered = allEntries.filter((o) => {
    const tid = tids[o.i];
    return tid === undefined || primaryRigId === undefined || tid === primaryRigId;
  });
  const entries = filtered.length ? filtered : allEntries;
  // The shipped dict can hold two entries for the same frame (24 cast-wide, 22 of them differing
  // materially; Katsuro Walk@99/100/103 are the cases that matter). Make the choice explicit and
  // deterministic: first entry wins. That is the order the arrays are authored in, and measured
  // against the game's own bake it is the closer of the two (Walk@99 IoU 22.4% vs 20.2% for the
  // later entry), so "dictionary last-write-wins" would be a regression. Which of the pair the game
  // really draws on that frame still needs a runtime capture; the rest of the cast is unaffected.
  const sorted = entries.slice().sort((a, b) => a.f - b.f || a.i - b.i);
  const order = sorted.filter((o, idx) => idx === 0 || sorted[idx - 1]!.f !== o.f);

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

  const prevContentEntry = (from: (typeof order)[number]): RigKeyContent | undefined => {
    // An empty contentList is a hold boundary, not a blank pose. Walk back to the last entry that
    // actually contains a rig snapshot so the character keeps its pose through the hold
    // (Katsuro Crouch@58 is the measured case).
    let idx = order.indexOf(from);
    for (; idx >= 0; idx--) {
      const content = values[order[idx]!.i]?.contentList[0];
      if (content) return content;
    }
    return undefined;
  };

  const prevContent = prevContentEntry(prev);
  if (!prevContent) return null;
  const nextContent = values[next.i]?.contentList[0];
  const nextValue = values[next.i];
  const canvasActive = (anim.animationTimelines ?? []).some(
    (t) => t.timelineType === 'AnimationRig' && t.overrideGlobalCanvasSettings === true,
  );
  const canvasOf = (v: (typeof values)[number] | undefined) => ({
    active: canvasActive,
    scale: v?.overrideCanvasScale ?? 1,
    x: v?.overrideCanvasOffsetX ?? 0,
    y: v?.overrideCanvasOffsetY ?? 0,
    z: v?.overrideCanvasOffsetZ ?? 0,
    tweenDisabled: v?.tweenDisabled ?? false,
  });

  const stepTime = exact || !nextContent || next.f <= prev.f || opts.tween === false || nextValue?.tweenDisabled;
  if (stepTime) {
    return {
      frame,
      content: prevContent,
      bones: prevContent.boneTransformList.map(transformToPose),
      layers: layerFrameDataMap(prevContent),
      canvas: canvasOf(values[prev.i]),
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
    // Discreteness steps at the next key, not at the tween midpoint: a config or an enable flag
    // is not interpolable, and flipping it at t=0.5 pops the art half-way between two keys.
    layers: layerFrameDataMap(prevContent),
    canvas: canvasOf(values[prev.i]),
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
  /** `LAYERCONFIGROTATION_None` layers translate with the bone but never rotate. */
  rotationMode: string;
}

/**
 * Which config the frame draws. `SelectedConfig` names one by unique id; `NearestConfig` (98.2%
 * of layer frames) means "the config whose drawn orientation matches the pose", which only matters
 * on layers whose configs are actually distinct drawings — see `nearestConfigIndex`.
 */
export function resolveLayerSprite(
  layer: RigLayer,
  view: LayerFrameDataView | undefined,
  boneQuat?: Quat,
): LayerSprite | null {
  const list = layer.configurationList;
  if (!list.length) return null;
  let configIndex = 0;
  if (view && view.configState === 'LAYERCONFIGSTATE_SelectedConfig') {
    const found = list.findIndex((c) => c.uniqueId === view.selectedConfigId);
    if (found >= 0) configIndex = found;
  } else if (view && view.configState === 'LAYERCONFIGSTATE_NearestConfig') {
    configIndex = nearestConfigIndex(layer, boneQuat);
  }
  const config = list[configIndex]!;
  const boneIndex = config.boneIndices[0];
  if (boneIndex === undefined) return null;
  return {
    layerId: layer.uniqueId,
    layerName: layer.name,
    boneIndex,
    config,
    configIndex,
    rotationMode: view?.rotationMode ?? 'LAYERCONFIGROTATION_Full',
  };
}


/**
 * Euler helpers for an editor pose delta.
 *
 * The delta lives in the bone's rest frame (BONE_BASIS), so the angles are read directly from the
 * quaternion: no render/UE permutation is involved. X and Z are perpendicular to the bone, Y twists
 * along it. Composition is Rz(z) * Ry(y) * Rx(x), the same order Blender's XYZ euler uses.
 */
export function composeEuler(xDeg: number, yDeg: number, zDeg: number): Quat {
  const half = (d: number): number => (d * DEG) / 2;
  const qx = { x: Math.sin(half(xDeg)), y: 0, z: 0, w: Math.cos(half(xDeg)) };
  const qy = { x: 0, y: Math.sin(half(yDeg)), z: 0, w: Math.cos(half(yDeg)) };
  const qz = { x: 0, y: 0, z: Math.sin(half(zDeg)), w: Math.cos(half(zDeg)) };
  return normalizeQuat(mulQuat(mulQuat(qz, qy), qx));
}

/** Decompose a pose delta back to X/Y/Z degrees. Order is Rz(z) * Ry(y) * Rx(x). */
export function decomposeEuler(q: Quat): { x: number; y: number; z: number } {
  const n = normalizeQuat(q);
  // Matrix elements of Rz * Ry * Rx, written in quaternion form.
  const sinY = Math.max(-1, Math.min(1, 2 * (n.w * n.y - n.z * n.x)));
  const y = Math.asin(sinY);
  const x = Math.atan2(2 * (n.y * n.z + n.w * n.x), 1 - 2 * (n.x * n.x + n.y * n.y));
  const z = Math.atan2(2 * (n.x * n.y + n.w * n.z), 1 - 2 * (n.y * n.y + n.z * n.z));
  return { x: x / DEG, y: y / DEG, z: z / DEG };
}
