import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FrameDraw, FrameDrawOptions, Quat } from '@smack/core';
import { conjQuat, mulQuat, normalizeQuat, rotate } from '@smack/core';
import { Stage } from './viewport/index';
import type { StageMode } from './viewport/index';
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

interface Transform {
  kind: Kind;
  axis: Axis;
  space: 'local' | 'world';
  startX: number;
  startY: number;
  parentQuat: Quat | null;
  start: { x: number; y: number; z: number; depthOffset: number; scaleX: number; scaleY: number; scaleZ: number; quat: Quat };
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

const DEG = Math.PI / 180;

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
  const [tab, setTab] = useState<Tab>('dopesheet');
  const [mode, setMode] = useState<StageMode>('2d');
  const [restPose, setRestPose] = useState(false);
  const [showBones, setShowBones] = useState(initialParams.get('bones') === '1');
  const [showDepth, setShowDepth] = useState(false);
  const [pickedBone, setPickedBone] = useState<number | null>(null);
  const [space, setSpace] = useState<'local' | 'world'>('local');
  const [relief, setRelief] = useState(() => {
    // `?relief=N` lets the tilted views be measured headlessly; the UI default stays 0 because the
    // shipped captures show no puff. Used by tools/check-3d.mjs to score the relief grid.
    const m = typeof location !== 'undefined' ? /[?&]relief=([\d.]+)/.exec(location.search) : null;
    const n = Number(m?.[1]);
    return Number.isFinite(n) ? n : 0;
  });
  // Authored depth separates layers by up to 4 rig units, and the head carries -0.96 of that: at a
  // wide yaw it slides a few art pixels off the neck and the character reads as detached. The tilted
  // views scale the whole spread (0 = one flat stack, 1 = full authored depth); the default keeps the
  // worst drift around 1.7 art px at the 55-degree yaw limit, and the slider goes to 1 for the full
  // parallax.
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
    setLoaded(null);
    setError(null);
    loadCharacter(source, current)
      .then((next) => {
        if (cancelled) return;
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

  const draw: FrameDraw | null = useMemo(() => {
    if (!loaded) return null;
    const anim = merged();
    if (!anim) return null;
    const measure = makeContentMeasure(loaded);
    return drawFrame(loaded, anim, frame, { ...BASE_OPTIONS, restPose, measure });
  }, [loaded, frame, restPose, merged, doc]);

  const frameCount = doc?.numFrames ?? 1;
  const animName = animations[animIndex]?.name ?? '';

  const startTransform = useCallback(
    (kind: Kind) => {
      const ref = selection[0];
      if (!ref || ref.boneIndex === undefined) return;
      const x = selectedValue('x');
      const y = selectedValue('y');
      const z = selectedValue('z');
      const d = selectedValue('depthOffset');
      const sx = selectedValue('scaleX');
      const sy = selectedValue('scaleY');
      const sz = selectedValue('scaleZ');
      const q = selectedValue('rotationQuat');
      if (typeof x !== 'number' || typeof q === 'number' || !q) return;
      // Parent world quaternion: world-space drags are rotated into parent space because the
      // stored x/y are parent-local.
      const rig = project?.animationRigs[0];
      const bone = rig?.bones.find((b) => b.boneIndex === ref.boneIndex);
      const parent = draw?.bones.find((b) => b.boneIndex === bone?.parentIndex);
      beginEdit();
      setTransform({
        kind,
        axis: null,
        space,
        startX: -1,
        startY: -1,
        parentQuat: parent ? parent.worldQuat : null,
        start: {
          x,
          y: typeof y === 'number' ? y : 0,
          z: typeof z === 'number' ? z : 0,
          depthOffset: typeof d === 'number' ? d : 0,
          scaleX: typeof sx === 'number' ? sx : 1,
          scaleY: typeof sy === 'number' ? sy : 1,
          scaleZ: typeof sz === 'number' ? sz : 1,
          quat: q,
        },
      });
    },
    [selection, selectedValue, beginEdit, space, project, draw, setTransform],
  );

  // Cancel restores the snapshot beginEdit() pushed at the start of the gesture, so the pose
  // snaps back and no edit remains. The ref clears first, so a pointermove already queued behind
  // the cancel cannot re-apply the delta through a stale closure.
  const cancelTransform = useCallback(() => {
    cancelEdit();
    setTransform(null);
  }, [cancelEdit, setTransform]);

  const commitTransform = useCallback(() => setTransform(null), [setTransform]);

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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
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
      const active = txRef.current;
      if (!active) {
        if (k === 'g') startTransform('grab');
        else if (k === 'r') startTransform('rotate');
        else if (k === 's') startTransform('scale');
        return;
      }
      if (k === 'x' || k === 'y' || k === 'z') {
        e.preventDefault();
        setTransform({ ...active, axis: k as Axis });
      } else if (e.key === 'Escape') {
        cancelTransform();
      } else if (e.key === 'Enter') {
        commitTransform();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [startTransform, cancelTransform, commitTransform, setTransform]);

  const applyTransform = (clientX: number, clientY: number) => {
    const tx = txRef.current;
    if (!tx) return;
    // First move after G/R/S anchors the gesture, so the jump from the old pointer is not applied.
    if (tx.startX < 0) {
      setTransform({ ...tx, startX: clientX, startY: clientY });
      return;
    }
    const dx = clientX - tx.startX;
    const dy = clientY - tx.startY;
    const axis = tx.axis;
    if (tx.kind === 'grab') {
      if (axis === 'z') {
        setValueLive('depthOffset', tx.start.depthOffset + dx * 2);
        return;
      }
      let dxu = dx * 0.02;
      let dyu = -dy * 0.02;
      if (axis === 'x') dyu = 0;
      if (axis === 'y') dxu = 0;
      if (tx.space === 'world' && tx.parentQuat) {
        // Stored x/y are parent-local, so a world-space drag is rotated into that space.
        const v = rotate(conjQuat(tx.parentQuat), { x: dxu, y: dyu, z: 0 });
        dxu = v.x;
        dyu = v.y;
      }
      setValueLive('x', tx.start.x + dxu);
      setValueLive('y', tx.start.y + dyu);
      return;
    }
    if (tx.kind === 'rotate') {
      const angle = dx * 0.6 * DEG;
      const s2 = Math.sin(angle / 2);
      const c2 = Math.cos(angle / 2);
      // No axis = local roll (in-plane). X/Y/Z = rotate around that WORLD axis; Y is the
      // turn the Smack Studio editor shows when it spins the character.
      if (tx.axis === null) {
        setValueLive('rotationQuat', normalizeQuat(mulQuat(tx.start.quat, { x: 0, y: 0, z: s2, w: c2 })));
        return;
      }
      const d =
        tx.axis === 'x'
          ? { x: s2, y: 0, z: 0, w: c2 }
          : tx.axis === 'y'
            ? { x: 0, y: s2, z: 0, w: c2 }
            : { x: 0, y: 0, z: s2, w: c2 };
      const parent = tx.parentQuat ?? { x: 0, y: 0, z: 0, w: 1 };
      const worldNext = mulQuat(d, mulQuat(parent, tx.start.quat));
      setValueLive('rotationQuat', normalizeQuat(mulQuat(conjQuat(parent), worldNext)));
      return;
    }
    const f = Math.max(0.05, 1 + dx * 0.006);
    if (axis === 'y') setValueLive('scaleY', tx.start.scaleY * f);
    else if (axis === 'z') setValueLive('scaleZ', tx.start.scaleZ * f);
    else if (axis === 'x') setValueLive('scaleX', tx.start.scaleX * f);
    else {
      setValueLive('scaleX', tx.start.scaleX * f);
      setValueLive('scaleY', tx.start.scaleY * f);
    }
  };

  const onStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    pointer.current = { x: e.clientX, y: e.clientY };
    if (txRef.current) applyTransform(e.clientX, e.clientY);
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

  const transformLabel = tx ? `${tx.kind.toUpperCase()}${tx.axis ? ' ' + tx.axis.toUpperCase() : ''}` : '';

  return (
    <div className="app">
      <header className="topbar">
        <span className="wordmark">Smack Studio Editor</span>
        <span className="sep" />
        <select value={current} onChange={(e) => setCurrent(e.target.value)} title="Character">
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
          className="stage"
          onPointerMove={onStagePointerMove}
          onPointerDown={() => {
            if (txRef.current) pointer.current = { x: pointer.current.x, y: pointer.current.y };
          }}
        >
          <Stage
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
            selectedBone={pickedBone}
            onSelectBone={onPickBone}
            onCancelEdit={() => {
              if (!txRef.current) return false;
              cancelTransform();
              return true;
            }}
          />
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
              <label className="check" title="Colour each layer by its depth sort key (z + depth offset)">
                <input type="checkbox" checked={showDepth} onChange={(e) => setShowDepth(e.target.checked)} /> depth
              </label>
            </div>
            <div className="group">
              <span className="group-label">transform</span>
              <div className="seg" title="Transform space: local uses the bone's parent axes, world uses screen axes">
                {(['local', 'world'] as const).map((s) => (
                  <button key={s} className={space === s ? 'on' : ''} onClick={() => setSpace(s)}>{s}</button>
                ))}
              </div>
              {/* Relief only exists where the layers are displaced (2.5D and 3D). Showing it in 2D
                  offered a control that provably did nothing. */}
              {mode !== '2d' && (
                <>
                  <label className="check" title="Depth spread between layers in the tilted views (1 = the full authored depthOffset and bone z, 0 = one flat stack). Wide values pull parts off each other at a large yaw.">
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
                  <label className="check" title="Relief strength: a multiplier on each layer's authored maxDepth range. 1 is the shipped physical scale; 2 (the default) doubles it.">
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
              <span className="small muted">{space} · X/Y/Z axis · Esc cancel</span>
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
            <PaintPanel project={project} index={loaded.index} atlases={loaded.atlases} />
          )}
          {tab === 'export' && loaded && project && (
            <ExportPanel project={project} index={loaded.index} atlases={loaded.atlases} />
          )}
        </div>
      </section>
    </div>
  );
}


