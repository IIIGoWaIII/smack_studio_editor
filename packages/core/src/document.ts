import type {
  Animation,
  AnimationRig,
  BoneTransform,
  CharacterProject,
  RigKeyContent,
  RigKeyValue,
} from './format';
import { bindForBone, deltaToLocalPose, snapshotToDelta, toUEQuat } from './rig';

const IDENTITY_QUAT = { x: 0, y: 0, z: 0, w: 1 };

export type Channel =
  | 'x'
  | 'y'
  | 'z'
  | 'rotationQuat'
  | 'scaleX'
  | 'scaleY'
  | 'scaleZ'
  | 'depthOffset';

export type Easing =
  | { kind: 'linear' }
  | { kind: 'step' }
  | { kind: 'hold' }
  | { kind: 'bezier'; x1: number; y1: number; x2: number; y2: number };

export interface KeyRef {
  timelineId: number;
  boneIndex?: number;
  frame: number;
  channel?: Channel;
}

export interface ScalarKey {
  frame: number;
  value: number;
  easing: Easing;
}

export interface QuatKey {
  frame: number;
  value: { x: number; y: number; z: number; w: number };
  easing: Easing;
}

export interface BoneChannelTracks {
  boneIndex: number;
  x: ScalarKey[];
  y: ScalarKey[];
  z: ScalarKey[];
  rotationQuat: QuatKey[];
  scaleX: ScalarKey[];
  scaleY: ScalarKey[];
  scaleZ: ScalarKey[];
  depthOffset: ScalarKey[];
}

export interface RigTimelineTrack {
  kind: 'rig';
  timelineId: number;
  animationRigUniqueId: string;
  bones: BoneChannelTracks[];
  /** Canvas/rig-frame markers keyed by frame (overrideCanvas*, tweenDisabled, layerFrameDatas source). */
  frames: RigFrameMarker[];
}

export interface RigFrameMarker {
  frame: number;
  overrideCanvasScale: number;
  overrideCanvasOffsetX: number;
  overrideCanvasOffsetY: number;
  overrideCanvasOffsetZ: number;
  tweenDisabled: boolean;
  /** Preserved layer frame datas from source; first seen wins. */
  layerFrameDatas: RigKeyContent['layerFrameDatas'];
}

export interface GenericKey<T = unknown> {
  frame: number;
  value: T;
  easing: Easing;
}

export interface GenericTimelineTrack {
  kind: 'generic';
  timelineId: number;
  timelineType: string;
  keys: GenericKey[];
}

export type TimelineTrack = RigTimelineTrack | GenericTimelineTrack;

export interface AnimationDoc {
  animationUniqueId: string;
  name: string;
  numFrames: number;
  animationGroupUniqueId: number;
  enabled: boolean;
  tracks: TimelineTrack[];
  /** Original animation timelines metadata preserved for export. */
  timelines: Animation['animationTimelines'];
  /** Preserved untouched dicts (bakedSprite etc.) */
  bakedSprite: {
    keys: number[];
    values: unknown[];
  };
  // preserve raw categories we don't model per-bone
  raw: {
    stageObjectTransform: { keys: number[]; timelineIds: number[]; values: unknown[] };
  };
}

export type CollisionPolicy = 'overwrite' | 'ripple' | 'reject';

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function easingEq(a: Easing, b: Easing): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function defaultEasing(): Easing {
  return { kind: 'linear' };
}

function scalarChannels(): Channel[] {
  return ['x', 'y', 'z', 'scaleX', 'scaleY', 'scaleZ', 'depthOffset'];
}

function ensureBoneTrack(track: RigTimelineTrack, boneIndex: number): BoneChannelTracks {
  let b = track.bones.find((x) => x.boneIndex === boneIndex);
  if (!b) {
    b = {
      boneIndex,
      x: [],
      y: [],
      z: [],
      rotationQuat: [],
      scaleX: [],
      scaleY: [],
      scaleZ: [],
      depthOffset: [],
    };
    track.bones.push(b);
    track.bones.sort((a, c) => a.boneIndex - c.boneIndex);
  }
  return b;
}

function getScalarArray(b: BoneChannelTracks, channel: Channel): ScalarKey[] {
  if (channel === 'rotationQuat') throw new Error('rotationQuat is not scalar');
  return b[channel];
}

function findScalar(keys: ScalarKey[], frame: number): ScalarKey | undefined {
  return keys.find((k) => k.frame === frame);
}
function findQuat(keys: QuatKey[], frame: number): QuatKey | undefined {
  return keys.find((k) => k.frame === frame);
}

function clampFrame(frame: number, numFrames: number): number {
  return Math.max(0, Math.min(numFrames - 1, frame));
}

function sortScalar(keys: ScalarKey[]): void {
  keys.sort((a, b) => a.frame - b.frame);
}
function sortQuat(keys: QuatKey[]): void {
  keys.sort((a, b) => a.frame - b.frame);
}

export function evaluateScalar(keys: ScalarKey[], frame: number, fallback: number): number {
  if (!keys.length) return fallback;
  const sorted = [...keys].sort((a, b) => a.frame - b.frame);
  if (frame <= sorted[0]!.frame) return sorted[0]!.value;
  const last = sorted[sorted.length - 1]!;
  if (frame >= last.frame) return last.value;
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i]!;
    const b = sorted[i + 1]!;
    if (frame < a.frame || frame > b.frame) continue;
    if (frame === a.frame) return a.value;
    if (frame === b.frame) return b.value;
    const span = b.frame - a.frame;
    if (span <= 0) return b.value;
    const t = (frame - a.frame) / span;
    const e = b.easing; // easing on segment ending at b
    if (e.kind === 'hold' || e.kind === 'step') return a.value;
    if (e.kind === 'linear') return a.value + (b.value - a.value) * t;
    // bezier: approximate with cubic bezier y for given x=t using Newton iterations
    const tt = cubicBezierTforX(t, e.x1, e.x2);
    const eased = cubicBezier(tt, e.y1, e.y2);
    return a.value + (b.value - a.value) * eased;
  }
  return last.value;
}

function cubicBezier(t: number, p1: number, p2: number): number {
  // B(t) for cubic with P0=0,P3=1
  const u = 1 - t;
  return 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t;
}
function cubicBezierDeriv(t: number, p1: number, p2: number): number {
  const u = 1 - t;
  return 3 * u * u * p1 + 6 * u * t * (p2 - p1) + 3 * t * t * (1 - p2);
}
function cubicBezierTforX(x: number, x1: number, x2: number): number {
  // Newton solve Bx(t)=x
  let t = x;
  for (let i = 0; i < 8; i++) {
    const v = cubicBezier(t, x1, x2) - x;
    const d = cubicBezierDeriv(t, x1, x2);
    if (Math.abs(d) < 1e-6) break;
    t -= v / d;
    t = Math.max(0, Math.min(1, t));
  }
  return t;
}

function slerpQuat(a: { x: number; y: number; z: number; w: number }, b: { x: number; y: number; z: number; w: number }, t: number): { x: number; y: number; z: number; w: number } {
  let cos = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
  let bx = b.x, by = b.y, bz = b.z, bw = b.w;
  if (cos < 0) { cos = -cos; bx = -bx; by = -by; bz = -bz; bw = -bw; }
  if (cos > 0.9995) {
    const x = a.x + (bx - a.x) * t;
    const y = a.y + (by - a.y) * t;
    const z = a.z + (bz - a.z) * t;
    const w = a.w + (bw - a.w) * t;
    const len = Math.hypot(x, y, z, w) || 1;
    return { x: x / len, y: y / len, z: z / len, w: w / len };
  }
  const theta = Math.acos(Math.max(-1, Math.min(1, cos)));
  const sin = Math.sin(theta);
  const wa = Math.sin((1 - t) * theta) / sin;
  const wb = Math.sin(t * theta) / sin;
  return { x: a.x * wa + bx * wb, y: a.y * wa + by * wb, z: a.z * wa + bz * wb, w: a.w * wa + bw * wb };
}

export function evaluateQuat(keys: QuatKey[], frame: number, fallback: { x: number; y: number; z: number; w: number }): { x: number; y: number; z: number; w: number } {
  if (!keys.length) return fallback;
  const sorted = [...keys].sort((a, b) => a.frame - b.frame);
  if (frame <= sorted[0]!.frame) return sorted[0]!.value;
  const last = sorted[sorted.length - 1]!;
  if (frame >= last.frame) return last.value;
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i]!;
    const b = sorted[i + 1]!;
    if (frame < a.frame || frame > b.frame) continue;
    if (frame === a.frame) return a.value;
    if (frame === b.frame) return b.value;
    const span = b.frame - a.frame;
    if (span <= 0) return b.value;
    const tRaw = (frame - a.frame) / span;
    const e = b.easing;
    if (e.kind === 'hold' || e.kind === 'step') return a.value;
    let t = tRaw;
    if (e.kind === 'bezier') {
      const tt = cubicBezierTforX(tRaw, e.x1, e.x2);
      t = cubicBezier(tt, e.y1, e.y2);
    }
    return slerpQuat(a.value, b.value, t);
  }
  return last.value;
}export function buildAnimationDoc(anim: Animation, rig: AnimationRig | undefined): AnimationDoc {
  const tracks: TimelineTrack[] = [];
  const rigTimelines = anim.animationTimelines.filter((t) => t.timelineType === 'AnimationRig');
  const otherTimelines = anim.animationTimelines.filter((t) => t.timelineType !== 'AnimationRig');

  // Build rig tracks from keyframes dict
  const keys = anim.animationRigKeyframesDict_keys ?? [];
  const timelineIds = anim.animationRigKeyframesDict_timelineIds ?? [];
  const values = anim.animationRigKeyframesDict_values ?? [];
  const n = Math.max(keys.length, values.length);
  // Map timelineId -> track
  const rigTrackById = new Map<number, RigTimelineTrack>();
  for (const tl of rigTimelines) {
    const track: RigTimelineTrack = {
      kind: 'rig',
      timelineId: tl.timelineId,
      animationRigUniqueId: tl.animationRigUniqueId || rig?.uniqueId || 'AnimRig_0',
      bones: [],
      frames: [],
    };
    rigTrackById.set(tl.timelineId, track);
    tracks.push(track);
  }
  // If keyframes reference a timelineId not present (stale), create track.
  const resolveRigTrack = (timelineId: number): RigTimelineTrack => {
    let t = rigTrackById.get(timelineId);
    if (!t) {
      t = { kind: 'rig', timelineId, animationRigUniqueId: rig?.uniqueId || 'AnimRig_0', bones: [], frames: [] };
      rigTrackById.set(timelineId, t);
      tracks.push(t);
    }
    return t;
  };

  // The rig dict can also hold entries for other timelines (Ari and Katsuro `Jump 2` frame 0 file
  // a PlayerHitbox pose before the AnimationRig one). Those are not bone poses for this animation:
  // keeping them created a rig track whose values belong to a hitbox and made the editor edit it.
  const primaryRigId = rigTimelines[0]?.timelineId;

  for (let i = 0; i < n; i++) {
    const frame = keys[i];
    if (frame === undefined) continue;
    const value = values[i];
    if (!value) continue;
    const entryTimelineId = timelineIds[i];
    if (entryTimelineId !== undefined && primaryRigId !== undefined && entryTimelineId !== primaryRigId) continue;
    const timelineId = entryTimelineId ?? primaryRigId ?? 0;
    const track = resolveRigTrack(timelineId);
    const marker: RigFrameMarker = {
      frame,
      overrideCanvasScale: value.overrideCanvasScale ?? 1,
      overrideCanvasOffsetX: value.overrideCanvasOffsetX ?? 0,
      overrideCanvasOffsetY: value.overrideCanvasOffsetY ?? 0,
      overrideCanvasOffsetZ: value.overrideCanvasOffsetZ ?? 0,
      tweenDisabled: !!value.tweenDisabled,
      layerFrameDatas: clone(value.contentList?.[0]?.layerFrameDatas ?? []),
    };
    // The first entry at a frame wins, matching sampleRig's playback rule. A later duplicate is
    // either a stale timeline entry or the pair that the game's bakes rank worse (Katsuro Walk@99).
    // The marker's layer state follows the same entry.
    const existingMarker = track.frames.find((m) => m.frame === frame);
    if (!existingMarker) track.frames.push(marker);
    const content = value.contentList?.[0];
    if (!content) {
      // An empty content list is a hold boundary: the game keeps the previous pose through this
      // frame. Copy the last channel value into a key here so the exported snapshot holds instead
      // of interpolating from the previous key straight to the next one (Katsuro Crouch@58).
      const holdEasing: Easing = { kind: 'hold' };
      for (const rigBone of rig?.bones ?? []) {
        const bone = ensureBoneTrack(track, rigBone.boneIndex);
        const lastScalar = (arr: ScalarKey[], fallback: number): number => {
          let value = fallback;
          for (const k of arr) if (k.frame < frame) value = k.value;
          return value;
        };
        const setHold = (ch: Exclude<Channel, 'rotationQuat'>, fallback: number) => {
          const arr = getScalarArray(bone, ch);
          if (!findScalar(arr, frame)) arr.push({ frame, value: lastScalar(arr, fallback), easing: holdEasing });
        };
        setHold('x', 0); setHold('y', 0); setHold('z', 0);
        setHold('scaleX', 1); setHold('scaleY', 1); setHold('scaleZ', 1);
        setHold('depthOffset', 0);
        if (!findQuat(bone.rotationQuat, frame)) {
          let quat = { ...IDENTITY_QUAT };
          for (const k of bone.rotationQuat) if (k.frame < frame) quat = k.value;
          bone.rotationQuat.push({ frame, value: { ...quat }, easing: holdEasing });
        }
      }
      continue;
    }
    for (const bt of content.boneTransformList ?? []) {
      const bone = ensureBoneTrack(track, bt.boneIndex);
      const easing: Easing = value.tweenDisabled ? { kind: 'hold' } : defaultEasing();
      // The document stores pose deltas from the bind pose, in the bone's rest frame. The file
      // snapshots stay absolute parent-local transforms, so the conversion happens exactly here and
      // is inverted in mergeToSnapshots. See docs/handoff/bone-transform-logic.html.
      const delta = snapshotToDelta(bindForBone(rig, bt.boneIndex), bt);
      const setScalar = (ch: Exclude<Channel, 'rotationQuat'>, val: number) => {
        const arr = getScalarArray(bone, ch);
        if (!findScalar(arr, frame)) arr.push({ frame, value: val, easing });
      };
      setScalar('x', delta.x); setScalar('y', delta.y); setScalar('z', delta.z);
      setScalar('scaleX', delta.scaleX); setScalar('scaleY', delta.scaleY); setScalar('scaleZ', delta.scaleZ);
      setScalar('depthOffset', delta.depthOffset);
      const q = delta.quat;
      if (!findQuat(bone.rotationQuat, frame)) {
        bone.rotationQuat.push({ frame, value: { x: q.x, y: q.y, z: q.z, w: q.w }, easing });
      }
    }
  }
  for (const t of rigTrackById.values()) {
    t.frames.sort((a, b) => a.frame - b.frame);
    for (const b of t.bones) {
      for (const ch of scalarChannels()) sortScalar(getScalarArray(b, ch));
      sortQuat(b.rotationQuat);
    }
  }

  // Generic timelines: keep whole-value keys (sprite/action/hitbox/grab/trigger etc.)
  // We read from the known dicts on the animation.
  const dicts: Array<{ type: string; keys: number[]; timelineIds: number[]; values: unknown[] }> = [];
  const anyAnim = anim as unknown as Record<string, unknown>;
  const pushDict = (type: string, prefix: string) => {
    const k = anyAnim[`${prefix}_keys`];
    const tid = anyAnim[`${prefix}_timelineIds`];
    const v = anyAnim[`${prefix}_values`];
    if (Array.isArray(k) && Array.isArray(v)) {
      dicts.push({ type, keys: k as number[], timelineIds: (Array.isArray(tid) ? tid : []) as number[], values: v as unknown[] });
    }
  };
  pushDict('Sprite', 'spriteKeyframesDict');
  pushDict('Action', 'actionKeyframesDict');
  pushDict('PlayerHitbox', 'playerHitboxKeyframesDict');
  pushDict('AttackHitbox', 'attackHitboxKeyframesDict');
  pushDict('TriggerHitbox', 'triggerHitboxKeyframesDict');
  pushDict('GrabLocator', 'grabLocatorKeyframesDict');
  // stageObjectTransform uses same arrays in some formats; include if present
  pushDict('StageObjectTransform', 'stageObjectTransformKeyframesDict');

  for (const tl of otherTimelines) {
    const dict = dicts.find((d) => d.type === tl.timelineType);
    const track: GenericTimelineTrack = { kind: 'generic', timelineId: tl.timelineId, timelineType: tl.timelineType, keys: [] };
    if (dict) {
      const n2 = Math.max(dict.keys.length, dict.values.length);
      for (let i = 0; i < n2; i++) {
        const frame = dict.keys[i];
        if (frame === undefined) continue;
        const tid = dict.timelineIds[i];
        if (tid !== undefined && tid !== tl.timelineId) continue;
        // if timelineIds missing, only assign when this is the only timeline of that type
        if (tid === undefined) {
          const sameType = otherTimelines.filter((x) => x.timelineType === tl.timelineType);
          if (sameType.length > 1 && sameType[0]?.timelineId !== tl.timelineId) continue;
        }
        const value = dict.values[i];
        const vObj = value as { tweenDisabled?: boolean } | undefined;
        const easing: Easing = vObj?.tweenDisabled ? { kind: 'hold' } : defaultEasing();
        track.keys.push({ frame, value: clone(value), easing });
      }
      track.keys.sort((a, b) => a.frame - b.frame);
    }
    tracks.push(track);
  }

  const bakedKeys = ((anyAnim['bakedSpriteKeyframesDict_keys'] as number[] | undefined) ?? []).slice();
  const bakedValues = ((anyAnim['bakedSpriteKeyframesDict_values'] as unknown[] | undefined) ?? []).map(clone);
  const sot = {
    keys: ((anyAnim['stageObjectTransformKeyframesDict_keys'] as number[] | undefined) ?? []).slice(),
    timelineIds: ((anyAnim['stageObjectTransformKeyframesDict_timelineIds'] as number[] | undefined) ?? []).slice(),
    values: ((anyAnim['stageObjectTransformKeyframesDict_values'] as unknown[] | undefined) ?? []).map(clone),
  };

  return {
    animationUniqueId: anim.uniqueId,
    name: anim.name,
    numFrames: anim.numFrames,
    animationGroupUniqueId: anim.animationGroupUniqueId,
    enabled: anim.enabled,
    tracks,
    timelines: clone(anim.animationTimelines),
    bakedSprite: { keys: bakedKeys, values: bakedValues },
    raw: { stageObjectTransform: sot },
  };
}
function findTrack(doc: AnimationDoc, timelineId: number): TimelineTrack | undefined {
  return doc.tracks.find((t) => t.timelineId === timelineId);
}

function keyRefMatchesScalar(ref: KeyRef, k: ScalarKey): boolean {
  return k.frame === ref.frame;
}

export function insertKey(doc: AnimationDoc, ref: KeyRef, value: number | { x: number; y: number; z: number; w: number }, easing: Easing = defaultEasing()): void {
  const track = findTrack(doc, ref.timelineId);
  if (!track || track.kind !== 'rig' || ref.boneIndex === undefined || !ref.channel) return;
  const frame = clampFrame(ref.frame, doc.numFrames);
  const bone = ensureBoneTrack(track, ref.boneIndex);
  if (ref.channel === 'rotationQuat') {
    const v = value as { x: number; y: number; z: number; w: number };
    const ex = findQuat(bone.rotationQuat, frame);
    if (ex) { ex.value = clone(v); ex.easing = easing; } else { bone.rotationQuat.push({ frame, value: clone(v), easing }); sortQuat(bone.rotationQuat); }
    return;
  }
  const arr = getScalarArray(bone, ref.channel);
  const ex = findScalar(arr, frame);
  if (ex) { ex.value = value as number; ex.easing = easing; } else { arr.push({ frame, value: value as number, easing }); sortScalar(arr); }
}

export function setEasing(doc: AnimationDoc, ref: KeyRef, easing: Easing): void {
  const track = findTrack(doc, ref.timelineId);
  if (!track) return;
  if (track.kind === 'generic') {
    const k = track.keys.find((x) => x.frame === ref.frame);
    if (k) k.easing = easing;
    return;
  }
  if (ref.boneIndex === undefined) return;
  const bone = ensureBoneTrack(track, ref.boneIndex);
  if (ref.channel === 'rotationQuat') {
    const k = findQuat(bone.rotationQuat, ref.frame);
    if (k) k.easing = easing;
    return;
  }
  if (ref.channel) {
    const k = findScalar(getScalarArray(bone, ref.channel), ref.frame);
    if (k) k.easing = easing;
  } else {
    for (const ch of scalarChannels()) {
      const k = findScalar(getScalarArray(bone, ch), ref.frame);
      if (k) k.easing = easing;
    }
    const q = findQuat(bone.rotationQuat, ref.frame);
    if (q) q.easing = easing;
  }
}

export function setChannelValue(doc: AnimationDoc, ref: KeyRef, channel: Channel, value: number | { x: number; y: number; z: number; w: number }): void {
  const track = findTrack(doc, ref.timelineId);
  const bone = track?.kind === 'rig' && track.bones.find(b => b.boneIndex === ref.boneIndex);
  const existing = bone && bone[channel].find(k => k.frame === ref.frame);
  insertKey(doc, { ...ref, channel }, value, existing ? existing.easing : defaultEasing());
}

export function deleteKeys(doc: AnimationDoc, refs: KeyRef[]): void {
  for (const ref of refs) {
    const track = findTrack(doc, ref.timelineId);
    if (!track) continue;
    if (track.kind === 'generic') {
      track.keys = track.keys.filter((k) => k.frame !== ref.frame);
      continue;
    }
    if (ref.boneIndex === undefined) {
      // delete whole rig frame marker and all bone keys at frame
      track.frames = track.frames.filter((f) => f.frame !== ref.frame);
      for (const b of track.bones) {
        for (const ch of scalarChannels()) {
          const arr = getScalarArray(b, ch);
          b[ch] = arr.filter((k) => k.frame !== ref.frame) as never;
        }
        b.rotationQuat = b.rotationQuat.filter((k) => k.frame !== ref.frame);
      }
      continue;
    }
    const bone = track.bones.find((b) => b.boneIndex === ref.boneIndex);
    if (!bone) continue;
    if (!ref.channel) {
      for (const ch of scalarChannels()) (bone[ch] as ScalarKey[]) = (bone[ch] as ScalarKey[]).filter((k) => k.frame !== ref.frame);
      bone.rotationQuat = bone.rotationQuat.filter((k) => k.frame !== ref.frame);
      continue;
    }
    if (ref.channel === 'rotationQuat') bone.rotationQuat = bone.rotationQuat.filter((k) => k.frame !== ref.frame);
    else (bone[ref.channel] as ScalarKey[]) = (bone[ref.channel] as ScalarKey[]).filter((k) => k.frame !== ref.frame);
  }
}

export function duplicateKeys(doc: AnimationDoc, refs: KeyRef[], offset: number): KeyRef[] {
  if (!offset || refs.some(r => r.frame + offset < 0 || r.frame + offset >= doc.numFrames)) return [];
  // Read overlapping sources before their destinations overwrite them.
  const ordered = [...refs].sort((a,b) => Math.sign(offset) * (b.frame - a.frame));
  const created: KeyRef[] = [];
  for (const ref of ordered) {
    const track = findTrack(doc, ref.timelineId);
    if (!track) continue;
    const targetFrame = clampFrame(ref.frame + offset, doc.numFrames);
    if (track.kind === 'generic') {
      const k = track.keys.find((x) => x.frame === ref.frame);
      if (!k) continue;
      const ex = track.keys.find((x) => x.frame === targetFrame);
      if (ex) { ex.value = clone(k.value); ex.easing = clone(k.easing); }
      else track.keys.push({ frame: targetFrame, value: clone(k.value), easing: clone(k.easing) });
      track.keys.sort((a, b) => a.frame - b.frame);
      created.push({ timelineId: ref.timelineId, frame: targetFrame });
      continue;
    }
    if (ref.boneIndex === undefined) continue;
    const bone = track.bones.find((b) => b.boneIndex === ref.boneIndex);
    if (!bone) continue;
    const channels: Channel[] = ref.channel ? [ref.channel] : [...scalarChannels(), 'rotationQuat'];
    for (const ch of channels) {
      if (ch === 'rotationQuat') {
        const k = findQuat(bone.rotationQuat, ref.frame);
        if (!k) continue;
        const ex = findQuat(bone.rotationQuat, targetFrame);
        if (ex) { ex.value = clone(k.value); ex.easing = clone(k.easing); }
        else { bone.rotationQuat.push({ frame: targetFrame, value: clone(k.value), easing: clone(k.easing) }); sortQuat(bone.rotationQuat); }
      } else {
        const arr = getScalarArray(bone, ch);
        const k = findScalar(arr, ref.frame);
        if (!k) continue;
        const ex = findScalar(arr, targetFrame);
        if (ex) { ex.value = k.value; ex.easing = clone(k.easing); }
        else { arr.push({ frame: targetFrame, value: k.value, easing: clone(k.easing) }); sortScalar(arr); }
      }
    }
    created.push({ timelineId: ref.timelineId, boneIndex: ref.boneIndex, frame: targetFrame, channel: ref.channel });
  }
  return created;
}
export function moveKeys(doc: AnimationDoc, refs: KeyRef[], deltaFrames: number, policy: CollisionPolicy = 'overwrite'): void {
  if (deltaFrames === 0) return;
  // Group by track for conflict detection.
  const byTrack = new Map<number, KeyRef[]>();
  for (const r of refs) {
    const arr = byTrack.get(r.timelineId) ?? [];
    arr.push(r);
    byTrack.set(r.timelineId, arr);
  }
  for (const [timelineId, trackRefs] of byTrack) {
    const track = findTrack(doc, timelineId);
    if (!track) continue;
    // Validate bounds
    for (const r of trackRefs) {
      const nf = r.frame + deltaFrames;
      if (nf < 0 || nf >= doc.numFrames) return; // reject whole op if out of range
    }
    if (track.kind === 'generic') {
      const movingFrames = new Set(trackRefs.map((r) => r.frame));
      const targets = new Set(trackRefs.map((r) => r.frame + deltaFrames));
      for (const k of track.keys) {
        if (!movingFrames.has(k.frame) && targets.has(k.frame)) {
          if (policy === 'reject') return;
          if (policy === 'overwrite') { /* will be removed */ }
          if (policy === 'ripple') {
            // ripple: shift colliding non-selected keys by delta
            // simple ripple: move all keys at/after min target forward
          }
        }
      }
      // apply
      const moving = track.keys.filter((k) => movingFrames.has(k.frame)).map((k) => ({ ...clone(k), frame: k.frame + deltaFrames }));
      if (policy === 'ripple') {
        const minTarget = Math.min(...trackRefs.map((r) => r.frame + deltaFrames));
        const dir = deltaFrames > 0 ? 1 : -1;
        for (const k of track.keys) {
          if (movingFrames.has(k.frame)) continue;
          if ((dir > 0 && k.frame >= minTarget) || (dir < 0 && k.frame <= minTarget)) {
            const nf = k.frame + deltaFrames;
            if (nf >= 0 && nf < doc.numFrames) k.frame = nf;
          }
        }
        track.keys = track.keys.filter((k) => movingFrames.has(k.frame) || !targets.has(k.frame));
        track.keys.push(...moving);
      } else {
        // overwrite or reject (no conflicts here)
        track.keys = track.keys.filter((k) => !movingFrames.has(k.frame) && !targets.has(k.frame));
        track.keys.push(...moving);
      }
      track.keys.sort((a, b) => a.frame - b.frame);
      continue;
    }

    // rig track
    // collect affected bone/channel/frame tuples
    type MoveOp = { boneIndex: number; channel: Channel; from: number; to: number; easing: Easing; value: number | { x: number; y: number; z: number; w: number } };
    const ops: MoveOp[] = [];
    for (const r of trackRefs) {
      if (r.boneIndex === undefined) continue;
      const bone = track.bones.find((b) => b.boneIndex === r.boneIndex);
      if (!bone) continue;
      const channels: Channel[] = r.channel ? [r.channel] : [...scalarChannels(), 'rotationQuat'];
      for (const ch of channels) {
        if (ch === 'rotationQuat') {
          const k = findQuat(bone.rotationQuat, r.frame);
          if (k) ops.push({ boneIndex: r.boneIndex, channel: ch, from: r.frame, to: r.frame + deltaFrames, easing: clone(k.easing), value: clone(k.value) });
        } else {
          const k = findScalar(getScalarArray(bone, ch), r.frame);
          if (k) ops.push({ boneIndex: r.boneIndex, channel: ch, from: r.frame, to: r.frame + deltaFrames, easing: clone(k.easing), value: k.value });
        }
      }
    }
    // collision check
    for (const op of ops) {
      const bone = ensureBoneTrack(track, op.boneIndex);
      const exists = op.channel === 'rotationQuat' ? findQuat(bone.rotationQuat, op.to) : findScalar(getScalarArray(bone, op.channel as Exclude<Channel, 'rotationQuat'>), op.to);
      const isMovingSource = ops.some((o) => o.boneIndex === op.boneIndex && o.channel === op.channel && o.from === op.to);
      if (exists && !isMovingSource) {
        if (policy === 'reject') return;
        if (policy === 'overwrite') {
          // remove target
          if (op.channel === 'rotationQuat') bone.rotationQuat = bone.rotationQuat.filter((k) => k.frame !== op.to);
          else (bone[op.channel] as ScalarKey[]) = (bone[op.channel] as ScalarKey[]).filter((k) => k.frame !== op.to);
        }
        if (policy === 'ripple') {
          // shift the blocking key by delta
          if (op.channel === 'rotationQuat') {
            const bk = findQuat(bone.rotationQuat, op.to);
            if (bk) bk.frame = clampFrame(bk.frame + deltaFrames, doc.numFrames);
            sortQuat(bone.rotationQuat);
          } else {
            const arr = getScalarArray(bone, op.channel as Exclude<Channel, 'rotationQuat'>);
            const bk = findScalar(arr, op.to);
            if (bk) bk.frame = clampFrame(bk.frame + deltaFrames, doc.numFrames);
            sortScalar(arr);
          }
        }
      }
    }
    // remove sources
    for (const op of ops) {
      const bone = ensureBoneTrack(track, op.boneIndex);
      if (op.channel === 'rotationQuat') bone.rotationQuat = bone.rotationQuat.filter((k) => k.frame !== op.from);
      else (bone[op.channel] as ScalarKey[]) = (bone[op.channel] as ScalarKey[]).filter((k) => k.frame !== op.from);
    }
    // add targets
    for (const op of ops) {
      insertKey(doc, { timelineId, boneIndex: op.boneIndex, frame: op.to, channel: op.channel }, op.value, op.easing);
    }
    // move markers if whole-frame refs (no boneIndex) - rare
    for (const r of trackRefs) {
      if (r.boneIndex !== undefined) continue;
      const m = track.frames.find((f) => f.frame === r.frame);
      if (m) m.frame = clampFrame(r.frame + deltaFrames, doc.numFrames);
    }
    track.frames.sort((a, b) => a.frame - b.frame);
  }
}
function quatEq(a: { x: number; y: number; z: number; w: number }, b: { x: number; y: number; z: number; w: number }, eps: number): boolean {
  // quaternions q and -q represent same rotation; compare both
  const direct = Math.abs(a.x - b.x) <= eps && Math.abs(a.y - b.y) <= eps && Math.abs(a.z - b.z) <= eps && Math.abs(a.w - b.w) <= eps;
  if (direct) return true;
  return Math.abs(a.x + b.x) <= eps && Math.abs(a.y + b.y) <= eps && Math.abs(a.z + b.z) <= eps && Math.abs(a.w + b.w) <= eps;
}

function poseEq(a: BoneTransform, b: BoneTransform): boolean {
  const se = 1e-5;
  const qe = 1e-6;
  return (
    Math.abs(a.x - b.x) <= se &&
    Math.abs(a.y - b.y) <= se &&
    Math.abs(a.z - b.z) <= se &&
    Math.abs(a.scaleX - b.scaleX) <= se &&
    Math.abs(a.scaleY - b.scaleY) <= se &&
    Math.abs(a.scaleZ - b.scaleZ) <= se &&
    Math.abs(a.depthOffset - b.depthOffset) <= se &&
    quatEq(a.rotationQuat, b.rotationQuat, qe)
  );
}

function fullTransform(bone: { boneIndex: number; parentIndex: number }, pose: {
  x: number; y: number; z: number; rotationQuat: { x: number; y: number; z: number; w: number };
  scaleX: number; scaleY: number; scaleZ: number; depthOffset: number;
}): BoneTransform {
  return {
    boneIndex: bone.boneIndex,
    x: pose.x,
    y: pose.y,
    z: pose.z,
    rotation: 0,
    tilt: 0,
    spin: 0,
    rotationQuat: { ...pose.rotationQuat },
    scaleX: pose.scaleX,
    scaleY: pose.scaleY,
    scaleZ: pose.scaleZ,
    applyScaleToChildren: true,
    depthOffset: pose.depthOffset,
    parentBoneIndex: bone.parentIndex,
  };
}

function collectRigFrames(track: RigTimelineTrack): number[] {
  const s = new Set<number>();
  for (const [i, marker] of track.frames.entries()) {
    s.add(marker.frame);
    const prev = track.frames[i - 1];
    // Other channels can be changed to linear inside a formerly rig-wide hold.
    if (marker.tweenDisabled && prev) {
      for (let f = prev.frame + 1; f < marker.frame; f++) s.add(f);
    }
  }
  for (const b of track.bones) {
    for (const ch of scalarChannels()) for (const k of getScalarArray(b, ch)) s.add(k.frame);
    for (const k of b.rotationQuat) s.add(k.frame);
  }
  // Snapshot interpolation is linear and has only one hold flag per rig.
  // Materialize intermediate frames wherever a channel needs its own timing.
  for (const bone of track.bones) {
    for (const channel of [...scalarChannels(), 'rotationQuat'] as const) {
      const keys = bone[channel];
      for (let i = 1; i < keys.length; i++) {
        const end = keys[i]!;
        if (isLinearEasing(end.easing)) continue;
        for (let f = keys[i-1]!.frame + 1; f < end.frame; f++) s.add(f);
      }
    }
  }
  const arr = [...s];
  arr.sort((a, b) => a - b);
  return arr;
}

function markerFor(track: RigTimelineTrack, frame: number): RigFrameMarker | undefined {
  // exact or previous
  const sorted = [...track.frames].sort((a, b) => a.frame - b.frame);
  let found: RigFrameMarker | undefined;
  for (const m of sorted) { if (m.frame <= frame) found = m; else break; }
  return found ?? sorted[0];
}

function isLinearEasing(e: Easing): boolean {
  return !e || e.kind === 'linear';
}

/** Drop an interior scalar key whose value is exactly the linear interpolation of its
 *  neighbours. The game tweens linearly, so such a key is redundant; dropping it is what
 *  keeps exported files small after per-bone editing. */
function pruneScalarKeys(keys: ScalarKey[]): ScalarKey[] {
  if (keys.length < 3) return keys;
  const sorted = [...keys].sort((a, b) => a.frame - b.frame);
  const out: ScalarKey[] = [sorted[0]!];
  for (let i = 1; i < sorted.length - 1; i++) {
    const a = out[out.length - 1]!;
    const b = sorted[i]!;
    const c = sorted[i + 1]!;
    const span = c.frame - a.frame;
    if (span > 0 && isLinearEasing(b.easing) && isLinearEasing(c.easing)) {
      const t = (b.frame - a.frame) / span;
      const interp = a.value + (c.value - a.value) * t;
      if (Math.abs(interp - b.value) <= 1e-5) continue;
    }
    out.push(b);
  }
  out.push(sorted[sorted.length - 1]!);
  // A trailing key equal to its predecessor is redundant: sampling clamps to the last key.
  while (out.length >= 2) {
    const last = out[out.length - 1]!;
    const prev = out[out.length - 2]!;
    if (isLinearEasing(prev.easing) && Math.abs(last.value - prev.value) <= 1e-5) out.pop();
    else break;
  }
  return out;
}

/**
 * Drop quaternion keys that the linear interpolation of their neighbours already reproduces.
 *
 * A repeated value is only redundant when the curve also holds through that frame. Dropping a key
 * that merely repeats its predecessor makes the next segment start easing early, which moves poses
 * between the two keys (Ari Idle@75 is the measured case: the hip quat repeats 72, and dropping 75
 * made the exported frame 49 degrees off).
 */
function pruneQuatKeys(keys: QuatKey[]): QuatKey[] {
  if (keys.length < 2) return keys;
  const sorted = [...keys].sort((a, b) => a.frame - b.frame);
  if (sorted.length < 3) {
    if (isLinearEasing(sorted[0]!.easing) && quatEq(sorted[0]!.value, sorted[1]!.value, 1e-6)) {
      return [sorted[0]!];
    }
    return sorted;
  }
  const out: QuatKey[] = [sorted[0]!];
  for (let i = 1; i < sorted.length - 1; i++) {
    const a = out[out.length - 1]!;
    const b = sorted[i]!;
    const c = sorted[i + 1]!;
    const span = c.frame - a.frame;
    if (span > 0 && isLinearEasing(b.easing) && isLinearEasing(c.easing)) {
      const t = (b.frame - a.frame) / span;
      const interp = slerpQuat(a.value, c.value, t);
      if (quatEq(interp, b.value, 1e-6)) continue;
    }
    out.push(b);
  }
  out.push(sorted[sorted.length - 1]!);
  // A trailing key equal to its predecessor is redundant: sampling clamps to the last key.
  while (out.length >= 2) {
    const last = out[out.length - 1]!;
    const prev = out[out.length - 2]!;
    if (isLinearEasing(prev.easing) && quatEq(last.value, prev.value, 1e-6)) out.pop();
    else break;
  }
  return out;
}

/** Remove a snapshot that is exactly the linear interpolation of its neighbours. This is
 *  what makes per-bone editing cheap: moving one channel out of a frame leaves a frame that
 *  linear tweening already reproduces, so it must not survive into the exported file. */
function collapseInterpolatedFrames(keys: number[], timelineIds: number[], values: RigKeyValue[]): void {
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 1; i < keys.length - 1; i++) {
      const prev = values[i - 1]!;
      const mid = values[i]!;
      const next = values[i + 1]!;
      const span = keys[i + 1]! - keys[i - 1]!;
      if (span <= 0) continue;
      const t = (keys[i]! - keys[i - 1]!) / span;
      const a = prev.contentList[0];
      const b = mid.contentList[0];
      const c = next.contentList[0];
      if (!a || !b || !c) continue;
      const canvasSame =
        mid.overrideCanvasScale === prev.overrideCanvasScale &&
        mid.overrideCanvasScale === next.overrideCanvasScale &&
        mid.overrideCanvasOffsetX === prev.overrideCanvasOffsetX &&
        mid.overrideCanvasOffsetX === next.overrideCanvasOffsetX &&
        mid.overrideCanvasOffsetY === prev.overrideCanvasOffsetY &&
        mid.overrideCanvasOffsetY === next.overrideCanvasOffsetY &&
        mid.overrideCanvasOffsetZ === prev.overrideCanvasOffsetZ &&
        mid.overrideCanvasOffsetZ === next.overrideCanvasOffsetZ &&
        !!mid.tweenDisabled === !!prev.tweenDisabled &&
        !!mid.tweenDisabled === !!next.tweenDisabled;
      if (!canvasSame || mid.tweenDisabled ||
          JSON.stringify(a.layerFrameDatas) !== JSON.stringify(b.layerFrameDatas)) continue;
      const byIndex = new Map(c.boneTransformList.map((x) => [x.boneIndex, x]));
      const same = b.boneTransformList.every((bone) => {
        const p = a.boneTransformList.find((x) => x.boneIndex === bone.boneIndex);
        const q = byIndex.get(bone.boneIndex);
        if (!p || !q) return false;
        const lerp = (u: number, v: number) => u + (v - u) * t;
        return (
          Math.abs(bone.x - lerp(p.x, q.x)) <= 1e-5 &&
          Math.abs(bone.y - lerp(p.y, q.y)) <= 1e-5 &&
          Math.abs(bone.z - lerp(p.z, q.z)) <= 1e-5 &&
          Math.abs(bone.depthOffset - lerp(p.depthOffset, q.depthOffset)) <= 1e-5 &&
          Math.abs(bone.scaleX - lerp(p.scaleX, q.scaleX)) <= 1e-5 &&
          Math.abs(bone.scaleY - lerp(p.scaleY, q.scaleY)) <= 1e-5 &&
          Math.abs(bone.scaleZ - lerp(p.scaleZ, q.scaleZ)) <= 1e-5 &&
          Math.abs(bone.rotationQuat.x - lerp(p.rotationQuat.x, q.rotationQuat.x)) <= 1e-5 &&
          Math.abs(bone.rotationQuat.y - lerp(p.rotationQuat.y, q.rotationQuat.y)) <= 1e-5 &&
          Math.abs(bone.rotationQuat.z - lerp(p.rotationQuat.z, q.rotationQuat.z)) <= 1e-5 &&
          Math.abs(bone.rotationQuat.w - lerp(p.rotationQuat.w, q.rotationQuat.w)) <= 1e-5
        );
      });
      if (!same) continue;
      keys.splice(i, 1);
      timelineIds.splice(i, 1);
      values.splice(i, 1);
      changed = true;
      break;
    }
  }
}

export function mergeToSnapshots(doc: AnimationDoc, anim: Animation, project: CharacterProject): Animation {
  const rig = project.animationRigs[0];
  const out = clone(anim);  // keep metadata
  out.name = doc.name;
  out.numFrames = doc.numFrames;
  out.animationGroupUniqueId = doc.animationGroupUniqueId;
  out.enabled = doc.enabled;
  out.animationTimelines = clone(doc.timelines);

  // rig
  const rigTrack = doc.tracks.find((t): t is RigTimelineTrack => t.kind === 'rig');
  if (rigTrack && rig) {
    const pruned: RigTimelineTrack = {
      ...rigTrack,
      bones: rigTrack.bones.map((b) => ({
        ...b,
        x: pruneScalarKeys(b.x),
        y: pruneScalarKeys(b.y),
        z: pruneScalarKeys(b.z),
        depthOffset: pruneScalarKeys(b.depthOffset),
        scaleX: pruneScalarKeys(b.scaleX),
        scaleY: pruneScalarKeys(b.scaleY),
        scaleZ: pruneScalarKeys(b.scaleZ),
        rotationQuat: pruneQuatKeys(b.rotationQuat),
      })),
    };
    const frames = collectRigFrames(pruned);
    const keys: number[] = [];
    const timelineIds: number[] = [];
    const values: RigKeyValue[] = [];
    for (const frame of frames) {
      if (frame < 0 || frame >= doc.numFrames) continue;
      const marker = markerFor(rigTrack, frame);
      const boneTransformList: BoneTransform[] = [];
      for (const bone of rig.bones) {
        const bind = bindForBone(rig, bone.boneIndex);
        const bt = pruned.bones.find((b) => b.boneIndex === bone.boneIndex);
        // Unkeyed delta channels are the rest pose: zero offset, identity rotation, unit scale.
        const delta = {
          x: bt ? evaluateScalar(bt.x, frame, 0) : 0,
          y: bt ? evaluateScalar(bt.y, frame, 0) : 0,
          z: bt ? evaluateScalar(bt.z, frame, 0) : 0,
          quat: bt ? evaluateQuat(bt.rotationQuat, frame, { ...IDENTITY_QUAT }) : { ...IDENTITY_QUAT },
          scaleX: bt ? evaluateScalar(bt.scaleX, frame, 1) : 1,
          scaleY: bt ? evaluateScalar(bt.scaleY, frame, 1) : 1,
          scaleZ: bt ? evaluateScalar(bt.scaleZ, frame, 1) : 1,
          depthOffset: bt ? evaluateScalar(bt.depthOffset, frame, 0) : 0,
        };
        const local = deltaToLocalPose(bind, delta);
        // `deltaToLocalPose` returns a render-space quaternion; the file stores UE axes.
        boneTransformList.push(
          fullTransform(bone, { ...local, rotationQuat: toUEQuat(local.quat) }),
        );
      }

      const content: RigKeyContent = {
        animationRigUniqueId: rigTrack.animationRigUniqueId || rig.uniqueId,
        layerFrameDatas: clone(marker?.layerFrameDatas ?? (anim.animationRigKeyframesDict_values?.[0]?.contentList?.[0]?.layerFrameDatas ?? [])),
        boneTransformList,
      };
      const value: RigKeyValue = {
        contentList: [content],
        overrideCanvasScale: marker?.overrideCanvasScale ?? 1,
        overrideCanvasOffsetX: marker?.overrideCanvasOffsetX ?? 0,
        overrideCanvasOffsetY: marker?.overrideCanvasOffsetY ?? 0,
        overrideCanvasOffsetZ: marker?.overrideCanvasOffsetZ ?? 0,
        tweenDisabled: marker?.tweenDisabled ?? false,
      };
      keys.push(frame);
      timelineIds.push(rigTrack.timelineId);
      values.push(value);
    }
    // Only a *trailing* repeat is safe to drop: sampling clamps to the last key. An interior repeat
    // is a hold punctured by the next key, and collapsing it would start the next tween earlier
    // (Ari Idle@75: the pose repeats 72, the next key is 80, so 75 must stay).
    const canvasEq = (a: RigKeyValue, b: RigKeyValue): boolean =>
      (a.overrideCanvasScale ?? 0) === (b.overrideCanvasScale ?? 0) &&
      (a.overrideCanvasOffsetX ?? 0) === (b.overrideCanvasOffsetX ?? 0) &&
      (a.overrideCanvasOffsetY ?? 0) === (b.overrideCanvasOffsetY ?? 0) &&
      (a.overrideCanvasOffsetZ ?? 0) === (b.overrideCanvasOffsetZ ?? 0) &&
      !!a.tweenDisabled === !!b.tweenDisabled;
    while (keys.length >= 2) {
      const last = values[values.length - 1]!;
      const prev = values[values.length - 2]!;
      const lastBones = last.contentList[0]?.boneTransformList ?? [];
      const prevBones = prev.contentList[0]?.boneTransformList ?? [];
      const sameBones =
        lastBones.length === prevBones.length && lastBones.every((b, i) => poseEq(prevBones[i]!, b));
      const sameLayers =
        JSON.stringify(last.contentList[0]?.layerFrameDatas ?? []) ===
        JSON.stringify(prev.contentList[0]?.layerFrameDatas ?? []);
      if (!sameBones || !sameLayers || !canvasEq(last, prev)) break;
      keys.pop();
      timelineIds.pop();
      values.pop();
    }
    out.animationRigKeyframesDict_keys = keys;
    out.animationRigKeyframesDict_timelineIds = timelineIds;
    out.animationRigKeyframesDict_values = values;
    collapseInterpolatedFrames(out.animationRigKeyframesDict_keys, out.animationRigKeyframesDict_timelineIds, out.animationRigKeyframesDict_values);
  }

  // Generic tracks: emit per type
  const anyOut = out as unknown as Record<string, unknown>;
  const emitGeneric = (type: string, prefix: string) => {
    const tracks = doc.tracks.filter((t): t is GenericTimelineTrack => t.kind === 'generic' && t.timelineType === type);
    if (!tracks.length) {
      // if anim already had them, keep as-is unless we modeled none; preserve empty arrays
      if (anyOut[`${prefix}_keys`] === undefined) return;
      // keep existing
      return;
    }
    const keys: number[] = [];
    const timelineIds: number[] = [];
    const values: unknown[] = [];
    const entries: Array<{ frame: number; timelineId: number; value: unknown }> = [];
    for (const t of tracks) {
      for (const k of t.keys) {
        if (k.frame < 0 || k.frame >= doc.numFrames) continue;
        const v = clone(k.value) as Record<string, unknown>;
        if (k.easing.kind === 'hold' || k.easing.kind === 'step') v['tweenDisabled'] = true;
        else if ('tweenDisabled' in v) v['tweenDisabled'] = false;
        entries.push({ frame: k.frame, timelineId: t.timelineId, value: v });
      }
    }
    entries.sort((a, b) => a.frame - b.frame || a.timelineId - b.timelineId);
    // collapse identical consecutive? for generic leave as-is (not required), but avoid empties
    for (const e of entries) { keys.push(e.frame); timelineIds.push(e.timelineId); values.push(e.value); }
    anyOut[`${prefix}_keys`] = keys;
    anyOut[`${prefix}_timelineIds`] = timelineIds;
    anyOut[`${prefix}_values`] = values;
  };
  emitGeneric('Sprite', 'spriteKeyframesDict');
  emitGeneric('Action', 'actionKeyframesDict');
  emitGeneric('PlayerHitbox', 'playerHitboxKeyframesDict');
  emitGeneric('AttackHitbox', 'attackHitboxKeyframesDict');
  emitGeneric('TriggerHitbox', 'triggerHitboxKeyframesDict');
  emitGeneric('GrabLocator', 'grabLocatorKeyframesDict');
  emitGeneric('StageObjectTransform', 'stageObjectTransformKeyframesDict');

  // baked sprite preserved
  anyOut['bakedSpriteKeyframesDict_keys'] = clone(doc.bakedSprite.keys);
  anyOut['bakedSpriteKeyframesDict_values'] = clone(doc.bakedSprite.values);

  return out;
}