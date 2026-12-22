import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FrameDraw, FrameDrawOptions, Quat } from '@smack/core';
import {
  BONE_BASIS,
  bindForBone,
  conjQuat,
  mulQuat,
  normalizeQuat,
  renderPoseToDelta,
  rotate,
  sampleRig,
  toRenderQuat,
} from '@smack/core';
import { Stage, rigToWorld } from './viewport/index';
import type { StageApi, StageMode } from './viewport/index';
import { Dopesheet, DopesheetActions } from './editor/Dopesheet';
import { Inspector } from './editor/Inspector';
import { useEditor } from './editor/store';
import { CurveEditor } from './curves/CurveEditor';
import { PaintPanel } from './paint/PaintPanel';
import { ExportPanel } from './io';
import {
  drawFrame,
  loadCharacter,
  makeContentMeasure,
  resolveCharacterSource,
  type CharacterSource,
  type LoadedCharacter,
} from './loader';

type Tab = 'dopesheet' | 'curves' | 'paint' | 'export';
type Axis = 'x' | 'y' | 'z' | null;
type Kind = 'grab' | 'rotate' | 'scale';
type Orientation = 'global' | 'local';

interface Vec {
  x: number;
  y: number;
  z: number;
}

const IDENTITY: Quat = { x: 0, y: 0, z: 0, w: 1 };
const ZERO_VEC: Vec = { x: 0, y: 0, z: 0 };
const DEG = Math.PI / 180;

interface Transform {
  kind: Kind;
  axis: Axis;
  /** Exclude the axis instead of locking to it (Shift+X/Y/Z on grab). */
  plane: boolean;
  orient: Orientation;
  startX: number;
  startY: number;
  pointerX: number;
  pointerY: number;
  pivotRig: Vec;
  pivotClient: { x: number; y: number };
  startRig: Vec;
  parentWorldRig: Vec;
  parentWorldQuat: Quat;
  bindPos: Vec;
  bindQuat: Quat;
  restFrame: Quat;
  /** World (rig-space) axes of the bone's rest frame: X/Z perpendicular, Y along the blade. */
  frameWorld: Quat;
  startWorldQuat: Quat;
  start: {
    x: number;
    y: number;
    z: number;
    quat: Quat;
    scaleX: number;
    scaleY: number;
    scaleZ: number;
  };
  /** Grab delta accumulated so far, in rig units, after precision and snap. */
  appliedRig: Vec;
  /** Unconstrained pointer delta at the previous move, the precision integrator's anchor. */
  prevRawRig: Vec;
  prevAngle: number;
  accumAngle: number;
  anchored: boolean;
  trackball: boolean;
  numeric: string;
  ppu: number;
  viewport: { w: number; h: number };
  cameraForward: Vec;
  cameraRight: Vec;
  cameraUp: Vec;
  needsRebase: boolean;
  readout: number;
  axisFlipped: boolean;
}

function vecAdd(a: Vec, b: Vec): Vec {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}
function vecSub(a: Vec, b: Vec): Vec {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}
function vecScale(a: Vec, s: number): Vec {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}
function vecDot(a: Vec, b: Vec): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
function vecLength(a: Vec): number {
  return Math.hypot(a.x, a.y, a.z);
}
function vecNormalize(a: Vec): Vec {
  const l = vecLength(a) || 1;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
}
function vecSnap(a: Vec, step: number): Vec {
  return {
    x: Math.round(a.x / step) * step,
    y: Math.round(a.y / step) * step,
    z: Math.round(a.z / step) * step,
  };
}
function axisQuat(axis: Vec, radians: number): Quat {
  const s = Math.sin(radians / 2);
  return { x: axis.x * s, y: axis.y * s, z: axis.z * s, w: Math.cos(radians / 2) };
}
function wrapAngle(a: number): number {
  let v = a;
  while (v > Math.PI) v -= Math.PI * 2;
  while (v < -Math.PI) v += Math.PI * 2;
  return v;
}
/** Rig-space vector -> viewport world (X right, Y depth, Z up). */
function rigToWorldVec(v: Vec): Vec {
  return { x: v.x, y: -v.z, z: v.y };
}

/** Axis of the current gesture in rig space: world axes, or the bone's rest frame when local. */
function resolveAxis(tx: Transform, axis: 'x' | 'y' | 'z'): Vec {
  // Rotation shortcuts follow the viewport gizmo (Z up, Y into the screen).
  if (tx.kind === 'rotate') {
    const dir = axis === 'z' ? { x: 0, y: 1, z: 0 } : axis === 'y' ? { x: 0, y: 0, z: -1 } : { x: 1, y: 0, z: 0 };
    return tx.orient === 'global' ? dir : vecNormalize(rotate(tx.frameWorld, dir));
  }
  const base: Vec = axis === 'x' ? { x: 1, y: 0, z: 0 } : axis === 'y' ? { x: 0, y: 1, z: 0 } : { x: 0, y: 0, z: 1 };
  return tx.orient === 'global' ? base : vecNormalize(rotate(tx.frameWorld, base));
}

const BASE_OPTIONS: FrameDrawOptions = {
  canvasSize: 26,
  side: 0,
  kind: 'albedo',
  restPose: false,
  tween: true,
  parentTip: false,
  canvasCenterX: 0,
  canvasCenterY: 0,
  extraRotationDeg: 0,
  depthScale: 1,
};

const initialParams =
  typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
const initialAnim = initialParams.get('anim');
const initialFrame = Number(initialParams.get('frame') ?? '0');

export function App() {
  // Debug handle for tools/probe-stage.mjs: lets a headless probe drive the editor store.
  (window as unknown as { __editor?: unknown }).__editor = useEditor;
  const [source, setSource] = useState<CharacterSource | null>(null);
  const [current, setCurrent] = useState(initialParams.get('char') ?? 'Ari');
  const [loaded, setLoaded] = useState<LoadedCharacter | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paintRevision, setPaintRevision] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [tab, setTab] = useState<Tab>('dopesheet');
  const [mode, setMode] = useState<StageMode>('2d');
  const [restPose, setRestPose] = useState(false);
  const [showBones, setShowBones] = useState(initialParams.get('bones') === '1');
  const [showDepth, setShowDepth] = useState(false);
  const [pickedBone, setPickedBone] = useState<number | null>(null);
  const [orientation, setOrientation] = useState<Orientation>('global');
  const [pointerClient, setPointerClient] = useState({ x: 0, y: 0 });
  const stageApi = useRef<StageApi | null>(null);
  const stageEl = useRef<HTMLDivElement | null>(null);
  const [relief, setRelief] = useState(() => {
    const m = typeof location !== 'undefined' ? /[?&]relief=([\d.]+)/.exec(location.search) : null;
    const n = Number(m?.[1]);
    return Number.isFinite(n) ? n : 1;
  });
  // User-controlled multiplier for the authored joint depths.
  const [depth, setDepth] = useState(1);
  /** Hue rotation on the room's grid, like the shipped editor's CharacterEditorGridHueShift.
   *  Sampled from the shipped yaw-0 capture: its wall sits at hue 253 and its floor at 252, against our
   *  fitted teal at 158/163, so a 92 degree rotation reproduces the shipped room tint. */
  const [gridHue, setGridHue] = useState(Number(initialParams.get('hue') ?? 92));
  const [tx, setTx] = useState<Transform | null>(null);
  // The gesture math reads the ref, the HUD reads the state: state updates land a frame late,
  // which would let an event queued right after a cancel edit the cancelled pose again.
  const txRef = useRef<Transform | null>(null);
  const setTransform = useCallback((next: Transform | null) => {
    txRef.current = next;
    setTx(next);
  }, []);
  const pointer = useRef({ x: 0, y: 0 });

  const project = useEditor((s) => s.project);
  const animIndex = useEditor((s) => s.animIndex);
  const frame = useEditor((s) => s.frame);
  const setFrame = useEditor((s) => s.setFrame);
  const setAnimation = useEditor((s) => s.setAnimation);
  const load = useEditor((s) => s.load);
  const undo = useEditor((s) => s.undo);
  const redo = useEditor((s) => s.redo);
  const undoDepth = useEditor((s) => s.undoStack.length);
  const redoDepth = useEditor((s) => s.redoStack.length);
  const merged = useEditor((s) => s.merged);
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const select = useEditor((s) => s.select);
  const keysAt = useEditor((s) => s.keysAt);
  const rigTrack = useEditor((s) => s.rigTrack);
  const beginEdit = useEditor((s) => s.beginEdit);
  const setValueLive = useEditor((s) => s.setValueLive);
  const selectedValue = useEditor((s) => s.selectedValue);
  const cancelEdit = useEditor((s) => s.cancelEdit);

  useEffect(() => {
    resolveCharacterSource()
      .then((next) => {
        setSource(next);
        setError(null);
        if (!next.characters.includes(current) && next.characters[0]) setCurrent(next.characters[0]);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  useEffect(() => {
    if (!source) return;
    let cancelled = false;
    let active: LoadedCharacter | undefined;
    function dispose(character: LoadedCharacter) {
      for (const texture of character.atlases) {
        texture.dispose();
        (texture.source.data as ImageBitmap).close?.();
      }
    }
    setLoaded(null);
    setError(null);
    loadCharacter(source, current)
      .then((next) => {
        if (cancelled) return dispose(next);
        active = next;
        setPaintRevision(0);
        setLoaded(next);
        const idle = next.project.animations.findIndex((a) => a.name === 'Idle');
        const wanted = initialAnim ? next.project.animations.findIndex((a) => a.name === initialAnim) : -1;
        load(next.project, next.index, wanted >= 0 ? wanted : idle >= 0 ? idle : 0);
        if (initialFrame > 0) setTimeout(() => setFrame(initialFrame), 0);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
      if (active) dispose(active);
    };
  }, [source, current, load]);

  const animations = project?.animations ?? [];
  const groups = useMemo(() => {
    if (!project) return [];
    return project.animationGroups.map((g) => ({
      name: g.name,
      animations: project.animations
        .map((a, index) => ({ a, index }))
        .filter(({ a }) => a.animationGroupUniqueId === g.uniqueId),
    }));
  }, [project]);

  // The rail opens the group that holds the current animation and remembers what the user closed.
  // Collapsed state is keyed by group name so it survives switching characters.
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const activeGroupName = useMemo(
    () => groups.find((g) => g.animations.some(({ index }) => index === animIndex))?.name ?? null,
    [groups, animIndex],
  );
  const groupOpen = (name: string): boolean =>
    collapsedGroups[name] === undefined ? name === activeGroupName : !collapsedGroups[name];

  const anim = useMemo(() => merged(), [merged, doc]);
  const measure = useMemo(() => loaded ? makeContentMeasure(loaded) : undefined, [loaded, paintRevision]);
  const draw: FrameDraw | null = useMemo(() => loaded && anim
    ? drawFrame(loaded, anim, frame, { ...BASE_OPTIONS, restPose, measure })
    : null, [loaded, anim, frame, restPose, measure]);
  const output = useMemo(() => tab === 'export' ? useEditor.getState().exportProject() : null, [tab, doc, project]);
  const dirty = useEditor(s => s.hasChanges()) || paintRevision > 0;
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  useEffect(() => setPlaying(false), [animIndex, current, tab]);
  useEffect(() => {
    if (!playing) return;
    const start = performance.now();
    const initial = useEditor.getState().frame;
    let request = 0;
    const tick = (now: number) => {
      const state = useEditor.getState();
      const next = (initial + Math.floor(Math.max(0, now - start) * 60 / 1000)) % Math.max(1, state.doc?.numFrames ?? 1);
      if (next !== state.frame) setFrame(next);
      request = requestAnimationFrame(tick);
    };
    request = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(request);
  }, [playing, setFrame]);

  const frameCount = doc?.numFrames ?? 1;
  const animName = animations[animIndex]?.name ?? '';

  const startTransform = useCallback(
    (kind: Kind) => {
      const ref = selection[0];
      if (!ref || ref.boneIndex === undefined || playing) return;
      const api = stageApi.current;
      const rig = project?.animationRigs[0];
      const pose = restPose && loaded && anim
        ? drawFrame(loaded, anim, frame, { ...BASE_OPTIONS, restPose: false, measure })
        : draw;
      const bone = pose?.bones.find((b) => b.boneIndex === ref.boneIndex);
      const def = rig?.bones.find((b) => b.boneIndex === ref.boneIndex);
      if (!api || !rig || !bone || !def) return;
      // Everything the gesture needs is captured once: the rest frame, the parent world, and the
      // absolute pose at the first frame. The transform then re-derives the bone's pose from the
      // pointer instead of accumulating pixel steps.
      const bind = bindForBone(rig, ref.boneIndex);
      const parent = pose?.bones.find((b) => b.boneIndex === def.parentIndex);
      const parentWorldQuat = normalizeQuat(parent ? parent.worldQuat : IDENTITY);
      const parentWorldRig = parent ? { ...parent.world } : { ...ZERO_VEC };
      const bindQuat = toRenderQuat(bind.rotationQuat);
      const restFrame = normalizeQuat(mulQuat(bindQuat, BONE_BASIS));
      const frameWorld = normalizeQuat(mulQuat(parentWorldQuat, restFrame));
      // Start from the *evaluated* pose, not only the exact key value: per-channel keys mean a
      // bone can be keyed on x but not on scale or rotation at this frame, and the transform must
      // continue from what the viewport shows.
      const mergedAnim = merged();
      const sample = mergedAnim ? sampleRig(mergedAnim, frame) : null;
      const posed = sample?.bones.find((b) => b.boneIndex === ref.boneIndex);
      const startDelta = posed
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
        : {
            x: 0,
            y: 0,
            z: 0,
            quat: { ...IDENTITY },
            scaleX: 1,
            scaleY: 1,
            scaleZ: 1,
            depthOffset: 0,
          };
      const pivotRig = { x: bone.world.x, y: bone.world.y, z: bone.world.z };
      const pivotWorld = rigToWorld(pivotRig.x, pivotRig.y, pivotRig.z);
      const camera = api.cameraBasis();
      setRestPose(false);
      if (ref.frame !== frame) select([{ ...ref, frame }]);
      beginEdit();
      setTransform({
        kind,
        axis: null,
        plane: false,
        orient: orientation,
        startX: -1,
        startY: -1,
        pointerX: 0,
        pointerY: 0,
        pivotRig,
        pivotClient: api.projectToClient(pivotWorld),
        startRig: { ...pivotRig },
        parentWorldRig,
        parentWorldQuat,
        bindPos: { x: bind.x, y: bind.y, z: bind.z },
        bindQuat,
        restFrame,
        frameWorld,
        startWorldQuat: normalizeQuat(bone.worldQuat),
        start: {
          x: startDelta.x,
          y: startDelta.y,
          z: startDelta.z,
          quat: { ...startDelta.quat },
          scaleX: startDelta.scaleX,
          scaleY: startDelta.scaleY,
          scaleZ: startDelta.scaleZ,
        },
        appliedRig: { ...ZERO_VEC },
        prevRawRig: { ...ZERO_VEC },
        prevAngle: 0,
        accumAngle: 0,
        anchored: false,
        trackball: false,
        numeric: '',
        ppu: api.worldPerPixelAt(pivotWorld),
        viewport: api.viewportSize(),
        cameraForward: camera.forward,
        cameraRight: camera.right,
        cameraUp: camera.up,
        needsRebase: false,
        readout: 0,
        axisFlipped: false,
      });
    },
    [selection, beginEdit, orientation, project, draw, merged, frame, setTransform, playing, select, restPose, loaded, anim, measure],
  );

  // Cancel restores the snapshot beginEdit() pushed at the start of the gesture, so the pose
  // snaps back and no edit remains. The ref clears first, so a pointermove already queued behind
  // the cancel cannot re-apply the delta through a stale closure.
  const cancelTransform = useCallback(() => {
    cancelEdit();
    setTransform(null);
  }, [cancelEdit, setTransform]);

  const commitTransform = useCallback(() => setTransform(null), [setTransform]);

  const applyGrab = (tx: Transform, appliedRig: Vec, readout: number, extra: Partial<Transform> = {}) => {
    const target = vecAdd(tx.startRig, appliedRig);
    const parentLocal = rotate(conjQuat(tx.parentWorldQuat), vecSub(target, tx.parentWorldRig));
    const delta = rotate(conjQuat(tx.restFrame), vecSub(parentLocal, tx.bindPos));
    setValueLive('x', delta.x);
    setValueLive('y', delta.y);
    setValueLive('z', delta.z);
    setTransform({ ...tx, appliedRig, readout, ...extra });
  };

  const applyRotate = (tx: Transform, worldQ: Quat, readout: number, extra: Partial<Transform> = {}) => {
    const parentLocal = normalizeQuat(mulQuat(conjQuat(tx.parentWorldQuat), worldQ));
    const deltaQ = normalizeQuat(
      mulQuat(conjQuat(BONE_BASIS), mulQuat(conjQuat(tx.bindQuat), mulQuat(parentLocal, BONE_BASIS))),
    );
    setValueLive('rotationQuat', deltaQ);
    setTransform({ ...tx, readout, ...extra });
  };

  const applyScale = (tx: Transform, factor: number, extra: Partial<Transform> = {}) => {
    // scaleZ is stored and round-tripped but no renderer consumes it, so S Z is a visible no-op
    // rather than silently falling back to a uniform scale.
    if (tx.axis === 'z') {
      setTransform({ ...tx, readout: factor, ...extra });
      return;
    }
    if (tx.axis === 'x') setValueLive('scaleX', tx.start.scaleX * factor);
    else if (tx.axis === 'y') setValueLive('scaleY', tx.start.scaleY * factor);
    else {
      setValueLive('scaleX', tx.start.scaleX * factor);
      setValueLive('scaleY', tx.start.scaleY * factor);
    }
    setTransform({ ...tx, readout: factor, ...extra });
  };

  const applyNumeric = (tx: Transform) => {
    const value = Number(tx.numeric);
    if (!tx.numeric || !Number.isFinite(value)) {
      setTransform(tx);
      return;
    }
    if (tx.kind === 'grab') {
      // A typed grab without an axis goes along X, like Blender's default free grab.
      const axis = resolveAxis(tx, tx.axis ?? 'x');
      applyGrab(tx, vecScale(axis, value), value, { needsRebase: false });
      return;
    }
    if (tx.kind === 'rotate') {
      const axis = tx.axis ? resolveAxis(tx, tx.axis) : tx.cameraForward;
      applyRotate(tx, mulQuat(axisQuat(axis, value * DEG), tx.startWorldQuat), value, { needsRebase: false });
      return;
    }
    applyScale(tx, Math.max(0.05, value), { needsRebase: false });
  };

  const resetPose = useCallback(
    (kind: 'g' | 'r' | 's') => {
      const ref = selection[0];
      if (!ref || ref.boneIndex === undefined) return;
      beginEdit();
      if (kind === 'g') {
        setValueLive('x', 0);
        setValueLive('y', 0);
        setValueLive('z', 0);
      } else if (kind === 'r') {
        setValueLive('rotationQuat', { ...IDENTITY });
      } else {
        setValueLive('scaleX', 1);
        setValueLive('scaleY', 1);
      }
      setTransform(null);
    },
    [selection, beginEdit, setValueLive, setTransform],
  );

  const nudgeDepth = useCallback(
    (delta: number) => {
      const ref = selection[0];
      if (!ref || ref.boneIndex === undefined) return;
      const current = selectedValue('depthOffset');
      beginEdit();
      setValueLive('depthOffset', (typeof current === 'number' ? current : 0) + delta);
      setTransform(null);
    },
    [selection, selectedValue, beginEdit, setValueLive, setTransform],
  );

  // Right click cancels anywhere in the app, not just over the viewport: the stage handles its
  // own right pointer-down (so the camera never starts a drag), this catches the rest.
  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      if (!txRef.current) return;
      e.preventDefault();
      cancelTransform();
    };
    window.addEventListener('contextmenu', onContextMenu);
    return () => window.removeEventListener('contextmenu', onContextMenu);
  }, [cancelTransform]);

  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandler.current = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t && ((t instanceof HTMLInputElement && !['range', 'checkbox'].includes(t.type)) || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
    const k = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (k === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (k === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      return;
    }

    if (e.altKey) {
      if (k === 'g') {
        e.preventDefault();
        resetPose('g');
      } else if (k === 'r') {
        e.preventDefault();
        resetPose('r');
      } else if (k === 's') {
        e.preventDefault();
        resetPose('s');
      } else if (e.key === 'PageUp' || e.key === 'PageDown') {
        e.preventDefault();
        nudgeDepth(e.key === 'PageUp' ? -1 : 1);
      }
      return;
    }

    const active = txRef.current;
    if (!active) {
      if (k === 'g') startTransform('grab');
      else if (k === 'r') startTransform('rotate');
      else if (k === 's') startTransform('scale');
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      cancelTransform();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      commitTransform();
      return;
    }
    if (k === 'x' || k === 'y' || k === 'z') {
      e.preventDefault();
      const plane = e.shiftKey && active.kind === 'grab';
      const key = k as 'x' | 'y' | 'z';
      let next: Transform;
      if (plane) {
        next = { ...active, axis: key, plane: true, needsRebase: true };
      } else if (active.axis === key) {
        if (!active.axisFlipped) {
          next = {
            ...active,
            axisFlipped: true,
            orient: active.orient === 'global' ? 'local' : 'global',
            plane: false,
            needsRebase: true,
          };
        } else {
          next = { ...active, axis: null, axisFlipped: false, plane: false, needsRebase: true };
        }
      } else {
        next = { ...active, axis: key, axisFlipped: false, plane: false, needsRebase: true };
      }
      setTransform(next);
      if (next.numeric) applyNumeric(next);
      return;
    }
    if (k === 'r' && active.kind === 'rotate') {
      e.preventDefault();
      // Re-anchor so the trackball starts from the current pointer instead of the gesture start.
      setTransform({
        ...active,
        trackball: !active.trackball,
        startX: -1,
        startY: -1,
        anchored: false,
        accumAngle: 0,
        needsRebase: true,
      });
      return;
    }
    if (e.key === '-') {
      e.preventDefault();
      const numeric = active.numeric.startsWith('-') ? active.numeric.slice(1) : `-${active.numeric}`;
      const next = { ...active, numeric, needsRebase: true };
      setTransform(next);
      applyNumeric(next);
      return;
    }
    if (/^[0-9.]$/.test(e.key)) {
      e.preventDefault();
      const next = { ...active, numeric: active.numeric + e.key, needsRebase: true };
      setTransform(next);
      applyNumeric(next);
      return;
    }
    if (e.key === 'Backspace') {
      e.preventDefault();
      const next = { ...active, numeric: active.numeric.slice(0, -1), needsRebase: true };
      setTransform(next);
      applyNumeric(next);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => keyHandler.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const applyTransform = (clientX: number, clientY: number, shift: boolean, ctrl: boolean) => {
    const tx = txRef.current;
    if (!tx) return;
    // First move after G/R/S anchors the gesture, so the jump from the old pointer is not applied.
    if (tx.startX < 0) {
      setTransform({ ...tx, startX: clientX, startY: clientY, pointerX: clientX, pointerY: clientY });
      return;
    }
    const next: Transform = { ...tx, pointerX: clientX, pointerY: clientY };
    if (next.numeric) {
      applyNumeric(next);
      return;
    }
    const api = stageApi.current;
    if (!api) return;

    if (next.kind === 'grab') {
      const axisDir = next.axis ? resolveAxis(next, next.axis) : null;
      // Always cast onto the camera-facing plane. A plane whose normal is the excluded axis is
      // edge-on in the front view (the camera ray lies in it), and Blender's own fallback there is
      // to move on screen and strip the excluded component, which is what the plane branch does.
      const normal = rigToWorldVec(next.cameraForward);
      const pointWorld = rigToWorld(next.startRig.x, next.startRig.y, next.startRig.z);
      const from = api.pointerOnPlane(next.startX, next.startY, pointWorld, normal);
      const to = api.pointerOnPlane(clientX, clientY, pointWorld, normal);
      if (!from || !to) return;
      let raw = vecSub(to, from);
      if (axisDir && next.plane) {
        raw = vecSub(raw, vecScale(axisDir, vecDot(raw, axisDir)));
      } else if (axisDir) {
        // A view-aligned axis has no screen projection; fall back to horizontal drag at the
        // current zoom so G Z still works in the front view.
        const align = Math.abs(vecDot(axisDir, next.cameraForward));
        raw =
          align < 0.96
            ? vecScale(axisDir, vecDot(raw, axisDir))
            : vecScale(axisDir, (clientX - next.startX) * next.ppu);
      }
      let applied: Vec;
      if (next.needsRebase) {
        applied = raw;
      } else {
        // Precision scales the movement since Shift went down, so pressing it never jumps.
        applied = vecAdd(next.appliedRig, vecScale(vecSub(raw, next.prevRawRig), shift ? 0.1 : 1));
      }
      if (ctrl) {
        const step = shift ? 0.1 : 0.5;
        applied =
          axisDir && !next.plane
            ? vecScale(axisDir, Math.round(vecDot(applied, axisDir) / step) * step)
            : vecSnap(applied, step);
      }
      applyGrab(next, applied, vecLength(applied), { prevRawRig: raw, needsRebase: false });
      return;
    }

    if (next.kind === 'rotate') {
      const pivot = next.pivotClient;
      if (next.trackball) {
        const dx = clientX - next.startX;
        const dy = clientY - next.startY;
        const rate = Math.PI / Math.max(1, Math.min(next.viewport.w, next.viewport.h));
        const qTrack = mulQuat(axisQuat(next.cameraRight, dy * rate), axisQuat(next.cameraUp, dx * rate));
        applyRotate(next, mulQuat(qTrack, next.startWorldQuat), 0);
        return;
      }
      // When the axis lies in the screen plane, a circular gesture is undefined
      // at the pivot. Drag across the axis to turn through a half revolution.
      if (next.axis) {
        const axis = resolveAxis(next, next.axis);
        if (Math.abs(vecDot(axis, next.cameraForward)) < 0.35) {
          const motion = (clientX - tx.pointerX) * vecDot(axis, next.cameraUp)
            - (clientY - tx.pointerY) * vecDot(axis, next.cameraRight);
          const accum = next.accumAngle + motion * DEG * (shift ? 0.1 : 1);
          const snap = (shift ? 1 : 5) * DEG;
          const theta = ctrl ? Math.round(accum / snap) * snap : accum;
          applyRotate(next, mulQuat(axisQuat(axis, theta), next.startWorldQuat), theta / DEG,
            { accumAngle: accum, anchored: true });
          return;
        }
      }
      const curr = Math.atan2(clientY - pivot.y, clientX - pivot.x);
      if (!next.anchored) {
        // Starting on top of the pivot makes atan2 meaningless; wait until the cursor is clear.
        if (Math.hypot(clientX - pivot.x, clientY - pivot.y) < 4) {
          setTransform(next);
          return;
        }
        setTransform({ ...next, prevAngle: curr, anchored: true });
        return;
      }
      const step = wrapAngle(curr - next.prevAngle);
      const accum = next.accumAngle + step * (shift ? 0.1 : 1);
      let theta = accum;
      if (ctrl) {
        const snap = (shift ? 1 : 5) * DEG;
        theta = Math.round(theta / snap) * snap;
      }
      const axis = next.axis ? resolveAxis(next, next.axis) : next.cameraForward;
      // Positive screen angle is clockwise; flip the world axis when it points at the camera.
      const sign = vecDot(axis, next.cameraForward) >= 0 ? 1 : -1;
      const worldQ = mulQuat(axisQuat(axis, theta * sign), next.startWorldQuat);
      applyRotate(next, worldQ, theta / DEG, { prevAngle: curr, accumAngle: accum, anchored: true });
      return;
    }

    const pivot = next.pivotClient;
    const d0 = Math.max(6, Math.hypot(next.startX - pivot.x, next.startY - pivot.y));
    const d1 = Math.hypot(clientX - pivot.x, clientY - pivot.y);
    let factor = d1 / d0;
    factor = 1 + (factor - 1) * (shift ? 0.1 : 1);
    if (ctrl) {
      const snap = shift ? 0.05 : 0.1;
      factor = Math.round(factor / snap) * snap;
    }
    applyScale(next, Math.max(0.05, factor));
  };

  const onStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    pointer.current = { x: e.clientX, y: e.clientY };
    setPointerClient({ x: e.clientX, y: e.clientY });
    if (txRef.current) applyTransform(e.clientX, e.clientY, e.shiftKey, e.ctrlKey || e.metaKey);
  };

  const onPickBone = (boneIndex: number | null) => {
    if (txRef.current) {
      // Left click applies the active operation instead of changing the selection.
      commitTransform();
      return;
    }
    setPickedBone(boneIndex);
    if (boneIndex === null) {
      select([]);
      return;
    }
    const track = rigTrack();
    const tl = track?.timelineId;
    if (tl === undefined) return;
    const channels = keysAt(boneIndex, frame);
    if (channels.length) {
      select([{ timelineId: tl, boneIndex, frame }]);
      return;
    }
    // No key on this frame: jump to the nearest key of that bone so G/R/S have something to
    // act on instead of silently doing nothing.
    const bone = track?.bones.find((b) => b.boneIndex === boneIndex);
    if (!bone) return;
    const frames = new Set<number>();
    for (const ch of ['x', 'y', 'z', 'rotationQuat', 'scaleX', 'scaleY', 'scaleZ', 'depthOffset'] as const) {
      for (const k of bone[ch] as { frame: number }[]) frames.add(k.frame);
    }
    if (!frames.size) return;
    const nearest = [...frames].sort((a, b) => Math.abs(a - frame) - Math.abs(b - frame) || a - b)[0]!;
    setFrame(nearest);
    select([{ timelineId: tl, boneIndex, frame: nearest }]);
  };

  const transformLabel = tx
    ? `${tx.kind.toUpperCase()}${tx.axis ? ' ' + tx.axis.toUpperCase() : ''}${tx.plane ? ' PLANE' : ''}`
    : '';
  const readoutText = tx
    ? tx.kind === 'grab'
      ? `${tx.readout.toFixed(3)} u`
      : tx.kind === 'rotate'
        ? `${tx.readout.toFixed(1)}°`
        : `x${tx.readout.toFixed(3)}`
    : '';

  const guide = useMemo(() => {
    if (!tx) return null;
    const api = stageApi.current;
    const host = stageEl.current;
    if (!api || !host) return null;
    const rect = host.getBoundingClientRect();
    const local = (p: { x: number; y: number }) => ({ x: p.x - rect.left, y: p.y - rect.top });
    const pivot = local(tx.pivotClient);
    const pointer = local(pointerClient);
    let axisLine: { a: { x: number; y: number }; b: { x: number; y: number } } | null = null;
    if ((tx.kind === 'grab' || tx.kind === 'rotate') && tx.axis) {
      const dir = resolveAxis(tx, tx.axis);
      const a = api.projectToClient(rigToWorld(tx.pivotRig.x, tx.pivotRig.y, tx.pivotRig.z));
      const b = api.projectToClient(
        rigToWorld(tx.pivotRig.x + dir.x * 6, tx.pivotRig.y + dir.y * 6, tx.pivotRig.z + dir.z * 6),
      );
      axisLine = { a: local(a), b: local(b) };
    }
    return { pivot, pointer, axisLine };
  }, [tx, pointerClient]);

  return (
    <div className="app">
      <header className="topbar">
        <span className="wordmark">Smack Studio Editor</span>
        <span className="sep" />
        <select value={current} onChange={(e) => { if (!dirty || window.confirm("Discard this character's session edits'")) setCurrent(e.target.value); }} title="Character">
          {(source?.characters ?? []).map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <select value={animIndex} onChange={(e) => setAnimation(Number(e.target.value))} title="Animation">
          {groups.map((g) => (
            <optgroup key={g.name} label={g.name}>
              {g.animations.map(({ a, index }) => (
                <option key={a.uniqueId} value={index}>{a.name}</option>
              ))}
            </optgroup>
          ))}
        </select>
        <button disabled={!anim} onClick={() => setPlaying(v => !v)}>{playing ? 'Pause' : 'Play'}</button>
        <span className="status">
          {animName}
          <span className="mono frame"> {String(frame).padStart(3, '0')}/{String(frameCount).padStart(3, '0')}</span>
        </span>
        <span className="spacer" />
        <button onClick={undo} disabled={!undoDepth} title="Undo (Ctrl+Z)">undo</button>
        <button onClick={redo} disabled={!redoDepth} title="Redo (Ctrl+Shift+Z)">redo</button>
      </header>

      {error && <div className="error">{error}</div>}

      <main className="body">
        <aside className="rail" aria-label="Animations">
          <div className="rail-head">
            <h2>Animations</h2>
            <span className="muted small">{animations.length}</span>
          </div>
          <div className="rail-list">
            {groups.map((group) => {
              const open = groupOpen(group.name);
              return (
                <section key={group.name} className="rail-group">
                  <button
                    className="rail-group-head"
                    onClick={() => setCollapsedGroups((s) => ({ ...s, [group.name]: open }))}
                    aria-expanded={open}
                  >
                    <span className={open ? 'chev open' : 'chev'} aria-hidden>▸</span>
                    <span>{group.name}</span>
                    <span className="muted small">{group.animations.length}</span>
                  </button>
                  {open &&
                    group.animations.map(({ a, index }) => (
                      <button
                        key={a.uniqueId}
                        className={index === animIndex ? 'rail-item on' : 'rail-item'}
                        onClick={() => setAnimation(index)}
                        title={a.name}
                      >
                        {a.name}
                      </button>
                    ))}
                </section>
              );
            })}
            {!groups.length && <p className="muted small rail-empty">load a character</p>}
          </div>
        </aside>

        <div
          ref={stageEl}
          className="stage"
          onPointerMove={onStagePointerMove}
          onPointerDown={() => {
            if (txRef.current) pointer.current = { x: pointer.current.x, y: pointer.current.y };
          }}
        >
          <Stage
            apiRef={stageApi}
            lockCamera={tx !== null}
            draw={draw}
            atlases={loaded?.atlases ?? []}
            index={loaded?.index}
            mode={mode}
            showBones={showBones}
            showGrid
            showDepthDebug={showDepth}
            relief={relief}
            depth={depth}
            gridHue={gridHue}
            selectedBone={selection[0]?.boneIndex ?? pickedBone}
            onSelectBone={onPickBone}
            onCancelEdit={() => {
              if (!txRef.current) return false;
              cancelTransform();
              return true;
            }}
          />
          {guide && (
            <svg className="tx-guide" aria-hidden="true">
              {guide.axisLine && (
                <line
                  className="axis"
                  x1={guide.axisLine.a.x}
                  y1={guide.axisLine.a.y}
                  x2={guide.axisLine.b.x}
                  y2={guide.axisLine.b.y}
                  stroke={tx?.axis === 'x' ? '#ff6b6b' : tx?.axis === 'y' ? '#7fd18a' : '#6aa9ff'}
                  strokeDasharray={tx?.orient === 'local' ? '6 5' : undefined}
                />
              )}
              <line className="rubber" x1={guide.pivot.x} y1={guide.pivot.y} x2={guide.pointer.x} y2={guide.pointer.y} />
              <circle className="pivot" cx={guide.pivot.x} cy={guide.pivot.y} r={4} />
            </svg>
          )}
          <div className="stage-controls">
            <div className="group">
              <span className="group-label">camera</span>
              <div className="seg">
                {(['2d', '2.5d', '3d'] as StageMode[]).map((m) => (
                  <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{m}</button>
                ))}
              </div>
            </div>
            <div className="group">
              <span className="group-label">display</span>
              <label className="check" title="Draw the bind pose the artwork was drawn in, ignoring animation keys">
                <input type="checkbox" checked={restPose} onChange={(e) => setRestPose(e.target.checked)} /> rest
              </label>
              <label className="check" title="Show the bone skeleton; click a bone to select it">
                <input type="checkbox" checked={showBones} onChange={(e) => setShowBones(e.target.checked)} /> bones
              </label>
              <label className="check" title="Grayscale depth view of the posed 3D surfaces: near the camera is white, far is black (clamped), as in Smack Studio's depth captures">
                <input type="checkbox" checked={showDepth} onChange={(e) => setShowDepth(e.target.checked)} /> depth
              </label>
            </div>
            <div className="group">
              <span className="group-label">transform</span>
              <div className="seg" title="Transform orientation. Global rotation uses Z up and Y into the screen; local uses the bone rest frame with +Y along the blade. Applies to grab and rotate; scale always uses the quad's own X/Y.">
                {(['global', 'local'] as const).map((s) => (
                  <button key={s} className={orientation === s ? 'on' : ''} onClick={() => setOrientation(s)}>{s}</button>
                ))}
              </div>
              {(mode !== '2d' || draw?.sprites.some(({ quat3d: q }) => Math.hypot(q.x, q.y) > 1e-4)) && (
                <>
                  <label className="check" title="Depth parallax between layers in the tilted views (1 = the animation's bone-z spread, 0 = one flat stack). Wide values pull parts off each other at a large yaw.">
                    depth
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={depth}
                      onChange={(e) => setDepth(Number(e.target.value))}
                      style={{ width: 80 }}
                    />
                    <span className="mono muted">{depth.toFixed(2)}</span>
                  </label>
                  <label className="check" title="Relief strength: a multiplier on each layer's authored maxDepth range. 1 uses the authored depth.">
                    relief
                    <input
                      type="range"
                      min={0}
                      max={2}
                      step={0.05}
                      value={relief}
                      onChange={(e) => setRelief(Number(e.target.value))}
                      style={{ width: 90 }}
                    />
                    <span className="mono muted">{relief.toFixed(2)}</span>
                  </label>
                  <label className="check" title="Hue rotation for the room grid, like the shipped editor's grid hue shift. 0 is the fitted teal; the shipped editor's own captures show the same room tinted pink, purple and yellow.">
                    grid
                    <input
                      type="range"
                      min={0}
                      max={360}
                      step={5}
                      value={gridHue}
                      onChange={(e) => setGridHue(Number(e.target.value))}
                      style={{ width: 80 }}
                    />
                    <span className="mono muted">{gridHue}°</span>
                  </label>
                </>
              )}
            </div>
          </div>
          {tx && (
            <div className="tx-hud">
              <span>{transformLabel}</span>
              <span className="mono">{readoutText}</span>
              <span className="small muted">
                {tx.numeric
                  ? `typed ${tx.numeric} · Enter confirm · Esc cancel`
                  : `${tx.orient}${tx.plane ? ' plane' : ''} · X/Y/Z axis · Shift fine · Ctrl snap${tx.kind === 'rotate' ? ' · R trackball' : ''} · Esc cancel`}
              </span>
            </div>
          )}
        </div>

        <aside className="panel">
          <Inspector />
        </aside>
      </main>

      <section className="bottom">
        <nav className="tabs">
          {(['dopesheet', 'curves', 'paint', 'export'] as Tab[]).map((t) => (
            <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>
          ))}
          {tab === 'dopesheet' && <DopesheetActions />}
        </nav>
        <div className="tab-body">
          {tab === 'dopesheet' && <Dopesheet />}
          {tab === 'curves' && <CurveEditor />}
          {tab === 'paint' && loaded && project && (
            <PaintPanel onPaint={() => { setPaintRevision(n => n + 1); setLoaded({ ...loaded }); }} project={project} index={loaded.index} atlases={loaded.atlases} />
          )}
          {tab === 'export' && loaded && output && (
            <ExportPanel edited={dirty} project={output} source={loaded} index={loaded.index} atlases={loaded.atlases} />
          )}
        </div>
      </section>
    </div>
  );
}


