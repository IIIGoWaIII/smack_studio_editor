import { create } from 'zustand';
import {
  bindForBone,
  buildAnimationDoc,
  deleteKeys,
  duplicateKeys,
  mergeToSnapshots,
  moveKeys,
  renderPoseToDelta,
  sampleRig,
  setChannelValue,
  setEasing,
  type Animation,
  type AnimationDoc,
  type CharacterProject,
  type Channel,
  type CollisionPolicy,
  type Easing,
  type KeyRef,
  type RigTimelineTrack,
  type TextureIndex,
} from '@smack/core';

/** Channels a rig key can carry. The dopesheet treats (bone, frame) as one key and moves
 *  every channel that has a key on that frame, which is the per-bone model. */
export const RIG_CHANNELS: Channel[] = [
  'x',
  'y',
  'z',
  'rotationQuat',
  'scaleX',
  'scaleY',
  'scaleZ',
  'depthOffset',
];

export interface BoneRow {
  boneIndex: number;
  name: string;
  parentIndex: number;
  depth: number;
}

export interface EditorState {
  project: CharacterProject | null;
  index: TextureIndex | null;
  animIndex: number;
  frame: number;
  doc: AnimationDoc | null;
  selection: KeyRef[];
  undoStack: string[];
  redoStack: string[];

  load(project: CharacterProject, index: TextureIndex, animIndex?: number): void;
  setAnimation(animIndex: number): void;
  setFrame(frame: number): void;
  select(refs: KeyRef[]): void;
  toggleSelect(ref: KeyRef): void;
  clearSelection(): void;

  moveSelected(delta: number, policy?: CollisionPolicy): void;
  deleteSelected(): void;
  duplicateSelected(offset: number): void;
  setSelectedEasing(easing: Easing): void;
  setSelectedValue(channel: Channel, value: number | { x: number; y: number; z: number; w: number }): void;
  /** Snapshot once before a live drag, then mutate without pushing undo per frame. */
  beginEdit(): void;
  setValueLive(channel: Channel, value: number | { x: number; y: number; z: number; w: number }): void;
  /** Discard the gesture `beginEdit()` opened: restore its snapshot and drop it, leaving no
   *  redo entry for a change that was cancelled. */
  cancelEdit(): void;
  selectedValue(channel: Channel): number | { x: number; y: number; z: number; w: number } | null;
  insertKey(boneIndex: number, frame: number): void;

  undo(): void;
  redo(): void;
  merged(): Animation | null;
  animation(): Animation | null;
  boneRows(): BoneRow[];
  rigTrack(): RigTimelineTrack | null;
  keysAt(boneIndex: number, frame: number): Channel[];
}

function snapshot(doc: AnimationDoc): string {
  return JSON.stringify(doc);
}

export const useEditor = create<EditorState>((set, get) => ({
  project: null,
  index: null,
  animIndex: 0,
  frame: 0,
  doc: null,
  selection: [],
  undoStack: [],
  redoStack: [],

  load(project, index, animIndex = 0) {
    const i = Math.max(0, Math.min(animIndex, project.animations.length - 1));
    const anim = project.animations[i]!;
    set({
      project,
      index,
      animIndex: i,
      frame: 0,
      doc: buildAnimationDoc(anim, project.animationRigs[0]),
      selection: [],
      undoStack: [],
      redoStack: [],
    });
  },

  setAnimation(animIndex) {
    const { project } = get();
    if (!project) return;
    const anim = project.animations[animIndex];
    if (!anim) return;
    set({
      animIndex,
      frame: 0,
      doc: buildAnimationDoc(anim, project.animationRigs[0]),
      selection: [],
      undoStack: [],
      redoStack: [],
    });
  },

  setFrame(frame) {
    const doc = get().doc;
    const max = (doc?.numFrames ?? 1) - 1;
    set({ frame: Math.max(0, Math.min(Math.round(frame), max)) });
  },

  select(refs) {
    set({ selection: refs });
  },

  toggleSelect(ref) {
    const { selection } = get();
    const i = selection.findIndex(
      (r) => r.boneIndex === ref.boneIndex && r.frame === ref.frame && r.timelineId === ref.timelineId,
    );
    set({ selection: i >= 0 ? selection.filter((_, j) => j !== i) : [...selection, ref] });
  },

  clearSelection() {
    set({ selection: [] });
  },

  keysAt(boneIndex, frame) {
    const track = get().rigTrack();
    if (!track) return [];
    const bt = track.bones.find((b) => b.boneIndex === boneIndex);
    if (!bt) return [];
    return RIG_CHANNELS.filter((ch) => {
      const arr = bt[ch] as { frame: number }[];
      return arr.some((k) => k.frame === frame);
    });
  },

  rigTrack() {
    const doc = get().doc;
    return (doc?.tracks.find((t): t is RigTimelineTrack => t.kind === 'rig') ?? null) as RigTimelineTrack | null;
  },

  moveSelected(delta, policy = 'overwrite') {
    const { doc, selection } = get();
    if (!doc || !delta) return;
    const track = get().rigTrack();
    if (!track) return;
    const before = snapshot(doc);
    for (const ref of selection) {
      const channels = ref.channel ? [ref.channel] : get().keysAt(ref.boneIndex!, ref.frame);
      for (const channel of channels) {
        moveKeys(doc, [{ timelineId: ref.timelineId, boneIndex: ref.boneIndex, frame: ref.frame, channel }], delta, policy);
      }
    }
    const moved = selection.map((r) => ({ ...r, frame: r.frame + delta }));
    set({ doc: { ...doc }, selection: moved, undoStack: [...get().undoStack, before], redoStack: [] });
  },

  deleteSelected() {
    const { doc, selection } = get();
    if (!doc || !selection.length) return;
    const before = snapshot(doc);
    for (const ref of selection) {
      const channels = ref.channel ? [ref.channel] : get().keysAt(ref.boneIndex!, ref.frame);
      for (const channel of channels) {
        deleteKeys(doc, [{ timelineId: ref.timelineId, boneIndex: ref.boneIndex, frame: ref.frame, channel }]);
      }
    }
    set({ doc: { ...doc }, selection: [], undoStack: [...get().undoStack, before], redoStack: [] });
  },

  duplicateSelected(offset) {
    const { doc, selection } = get();
    if (!doc || !selection.length || !offset) return;
    const before = snapshot(doc);
    const created: KeyRef[] = [];
    for (const ref of selection) {
      const channels = ref.channel ? [ref.channel] : get().keysAt(ref.boneIndex!, ref.frame);
      for (const channel of channels) {
        created.push(
          ...duplicateKeys(doc, [{ timelineId: ref.timelineId, boneIndex: ref.boneIndex, frame: ref.frame, channel }], offset),
        );
      }
    }
    set({ doc: { ...doc }, selection: created, undoStack: [...get().undoStack, before], redoStack: [] });
  },

  setSelectedEasing(easing) {
    const { doc, selection } = get();
    if (!doc || !selection.length) return;
    const before = snapshot(doc);
    for (const ref of selection) {
      const channels = ref.channel ? [ref.channel] : get().keysAt(ref.boneIndex!, ref.frame);
      for (const channel of channels) {
        setEasing(doc, { ...ref, channel }, easing);
      }
    }
    set({ doc: { ...doc }, undoStack: [...get().undoStack, before], redoStack: [] });
  },

  setSelectedValue(channel, value) {
    const { doc, selection } = get();
    if (!doc || !selection.length) return;
    const ref = selection[0]!;
    if (ref.boneIndex === undefined) return;
    const before = snapshot(doc);
    setChannelValue(doc, { ...ref, channel: undefined }, channel, value);
    set({ doc: { ...doc }, undoStack: [...get().undoStack, before], redoStack: [] });
  },

  beginEdit() {
    const doc = get().doc;
    if (!doc) return;
    set({ undoStack: [...get().undoStack, snapshot(doc)], redoStack: [] });
  },

  setValueLive(channel, value) {
    const { doc, selection } = get();
    const ref = selection[0];
    if (!doc || !ref || ref.boneIndex === undefined) return;
    setChannelValue(doc, { timelineId: ref.timelineId, boneIndex: ref.boneIndex, frame: ref.frame }, channel, value);
    set({ doc: { ...doc } });
  },

  cancelEdit() {
    const { doc, undoStack } = get();
    const prev = undoStack[undoStack.length - 1];
    if (!doc || !prev) return;
    // Selection survives the cancel, so the bone stays picked and G/R/S can be retried.
    set({
      doc: JSON.parse(prev) as AnimationDoc,
      undoStack: undoStack.slice(0, -1),
    });
  },

  selectedValue(channel) {
    const track = get().rigTrack();
    const ref = get().selection[0];
    if (!track || !ref || ref.boneIndex === undefined) return null;
    const bone = track.bones.find((b) => b.boneIndex === ref.boneIndex);
    if (!bone) return null;
    const keys = bone[channel] as { frame: number; value: number | { x: number; y: number; z: number; w: number } }[];
    return keys.find((k) => k.frame === ref.frame)?.value ?? null;
  },

  insertKey(boneIndex, frame) {
    const { doc, project } = get();
    const track = get().rigTrack();
    if (!doc || !project || !track) return;
    // Capture the currently evaluated pose so the new key does not move the character. The document
    // stores deltas from the bind pose, so sample the merged animation and convert at the boundary.
    const merged = get().merged();
    const sample = merged ? sampleRig(merged, frame) : null;
    const posed = sample?.bones.find((b) => b.boneIndex === boneIndex);
    const bind = bindForBone(project.animationRigs[0], boneIndex);
    const delta = posed
      ? renderPoseToDelta(bind, {
          x: posed.offset.x,
          y: posed.offset.y,
          z: posed.offset.z,
          quat: posed.quat,
          scaleX: posed.scale.x,
          scaleY: posed.scale.y,
          scaleZ: posed.scale.z,
          depthOffset: posed.depthOffset,
        })
      : { x: 0, y: 0, z: 0, quat: { x: 0, y: 0, z: 0, w: 1 }, scaleX: 1, scaleY: 1, scaleZ: 1, depthOffset: 0 };
    const before = snapshot(doc);
    for (const channel of RIG_CHANNELS) {
      const v = channel === 'rotationQuat' ? delta.quat : delta[channel];
      setChannelValue(doc, { timelineId: track.timelineId, boneIndex, frame }, channel, v);
    }
    set({
      doc: { ...doc },
      selection: [{ timelineId: track.timelineId, boneIndex, frame }],
      undoStack: [...get().undoStack, before],
      redoStack: [],
    });
  },

  undo() {
    const { doc, undoStack, redoStack } = get();
    if (!doc || !undoStack.length) return;
    const prev = undoStack[undoStack.length - 1]!;
    set({
      doc: JSON.parse(prev) as AnimationDoc,
      undoStack: undoStack.slice(0, -1),
      redoStack: [...redoStack, snapshot(doc)],
      selection: [],
    });
  },

  redo() {
    const { doc, undoStack, redoStack } = get();
    if (!doc || !redoStack.length) return;
    const next = redoStack[redoStack.length - 1]!;
    set({
      doc: JSON.parse(next) as AnimationDoc,
      redoStack: redoStack.slice(0, -1),
      undoStack: [...undoStack, snapshot(doc)],
      selection: [],
    });
  },

  merged() {
    const { doc, project, animIndex } = get();
    const anim = project?.animations[animIndex];
    if (!doc || !project || !anim) return null;
    return mergeToSnapshots(doc, anim, project);
  },

  animation() {
    const { project, animIndex } = get();
    return project?.animations[animIndex] ?? null;
  },

  boneRows() {
    const { project } = get();
    const rig = project?.animationRigs[0];
    if (!rig) return [];
    return [...rig.bones]
      .sort((a, b) => a.boneIndex - b.boneIndex)
      .map((b) => ({ boneIndex: b.boneIndex, name: b.name, parentIndex: b.parentIndex, depth: b.depth }));
  },
}));
