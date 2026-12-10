import type { ReactElement } from 'react';
import { useEffect, useRef } from 'react';
import type { MutableRefObject } from 'react';
import type { Texture } from 'three';
import type { FrameDraw, TextureIndex } from '@smack/core';
import { createStage, createStageApi, disposeStage, resizeStage, setStageMode, clampOrbitDistance, applyGridHue, MAX_TILT, MAX_YAW_25D, MAX_YAW_3D, MAX_CANVAS_SCALE, MIN_CANVAS_SCALE, type StageApi, type StageMode } from './stageCore';
import { applyRelief, rebuildSprites } from './sprites';
import { rebuildBones, pickBone } from './bones';

export interface StageProps {
  draw: FrameDraw | null;
  atlases: Texture[];
  index?: TextureIndex;
  mode: StageMode;
  showBones?: boolean;
  showGrid?: boolean;
  showDepthDebug?: boolean;
  /** Relief multiplier for the displaced shells (1 = the shipped physical scale from maxDepth, 2 =
   *  twice that, which is the editor default). */
  relief?: number;
  /** Display multiplier on the depth axis for the tilted views (1 = authored depthOffset/bone z). */
  depth?: number;
  /** Animation-wide bone-z spread in rig units, the constant the tilted views scale the stack to.
   *  Omitted falls back to this frame's spread. */
  depthSpread?: number;
  /** Hue rotation for the room grid, in degrees (0 = the fitted teal). The shipped editor exposes the
   *  same shift as a setting, which is why its captures come in pink, purple and yellow variants. */
  gridHue?: number;
  selectedBone?: number | null;
  onSelectBone?: (boneIndex: number | null) => void;
  /** Imperative projection/raycast surface for the transform controller. */
  apiRef?: MutableRefObject<StageApi | null>;
  /** A modal G/R/S gesture owns the pointer, so the camera must not orbit or pan under it. */
  lockCamera?: boolean;
  /** Right pointer-down inside the viewport, before any camera gesture. Return true to consume
   *  it, so a modal edit (G/R/S) cancels instead of the camera orbiting or panning. */
  onCancelEdit?: () => boolean;
}

const MAX_WHEEL_STEP = 40;

export function Stage(props: StageProps): ReactElement {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<ReturnType<typeof createStage> | null>(null);
  const propsRef = useRef(props);
  const wheelAccum = useRef(0);
  propsRef.current = props;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const state = createStage(host);
    // Debug handle: lets tools/capture-app.mjs inspect a live stage without a DevTools session.
    (window as unknown as { __stage?: unknown }).__stage = state;
    stateRef.current = state;
    const api = createStageApi(state);
    if (propsRef.current.apiRef) propsRef.current.apiRef.current = api;

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const cr = entry.contentRect;
        resizeStage(state, Math.floor(cr.width), Math.floor(cr.height));
        state.render();
      }
    });
    ro.observe(host);

    const onContextMenu = (e: MouseEvent): void => { e.preventDefault(); };
    host.addEventListener('contextmenu', onContextMenu);

    const onPointerDown = (e: PointerEvent): void => {
      if (e.button === 2 && propsRef.current.onCancelEdit?.()) {
        e.preventDefault();
        return;
      }
      state.pointerDown = { x: e.clientX, y: e.clientY };
      // A G/R/S gesture owns the pointer: let the pointerup commit/pick, but never orbit or pan.
      if (propsRef.current.lockCamera) return;
      // 2D is a fixed front view: there is nothing to drag, so its only pointer gesture is the
      // click that picks a bone. 2.5D and 3D orbit with the left button and pan with the right
      // or middle one.
      if (state.mode !== '2d') {
        if (e.button === 0) {
          state.dragging = { kind: 'orbit', x: e.clientX, y: e.clientY, button: e.button };
          host.setPointerCapture(e.pointerId);
        } else if (e.button === 1 || e.button === 2) {
          state.dragging = { kind: 'pan', x: e.clientX, y: e.clientY, button: e.button };
          host.setPointerCapture(e.pointerId);
        }
      }
    };

    const onPointerMove = (e: PointerEvent): void => {
      const drag = state.dragging;
      if (!drag) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.x = e.clientX;
      drag.y = e.clientY;

      if (drag.kind === 'orbit') {
        state.orbit.yaw -= dx * 0.005;
        state.orbit.pitch -= dy * 0.005;
        if (state.mode === '2.5d') {
          // 2.5D is a shallow orthographic tilt (the game's EDITORCAMERAMODE_25D): cap it well
          // before the billboards go edge-on.
          state.orbit.yaw = Math.max(-MAX_YAW_25D, Math.min(MAX_YAW_25D, state.orbit.yaw));
        } else {
          // Keep the camera inside the room's three walls; without this it swings out behind the
          // back wall and the floor is all that is left on screen.
          state.orbit.yaw = Math.max(-MAX_YAW_3D, Math.min(MAX_YAW_3D, state.orbit.yaw));
        }
        // Never orbit under the floor: it is a single-sided plane.
        state.orbit.pitch = Math.max(-MAX_TILT, Math.min(0, state.orbit.pitch));
      } else {
        const cam = state.mode === '3d' ? state.persp : state.ortho;
        const panSpeed =
          state.mode === '3d' ? state.orbit.distance * 0.002 : 1 / Math.max(1e-6, state.pxPerUnit);
        const m = cam.matrix.elements;
        const rx = m[0] ?? 1; const ry = m[1] ?? 0; const rz = m[2] ?? 0;
        const ux = m[4] ?? 0; const uy = m[5] ?? 1; const uz = m[6] ?? 0;
        state.orbit.target.x += (-dx * rx + dy * ux) * panSpeed;
        state.orbit.target.y += (-dx * ry + dy * uy) * panSpeed;
        state.orbit.target.z += (-dx * rz + dy * uz) * panSpeed;
      }
      state.render();
    };

    const endDrag = (e: PointerEvent): void => {
      const drag = state.dragging;
      const down = state.pointerDown;
      state.dragging = null;
      state.pointerDown = null;
      if (!drag && down) {
        const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
        if (moved < 4 && e.button === 0) {
          const picked = pickBone(state, e.clientX, e.clientY);
          propsRef.current.onSelectBone?.(picked);
        }
      } else if (drag && down) {
        const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
        if (drag.kind === 'orbit' && drag.button === 0 && moved < 4) {
          const picked = pickBone(state, e.clientX, e.clientY);
          propsRef.current.onSelectBone?.(picked);
        }
      }
      if (host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId);
    };

    const onPointerLeave = (e: PointerEvent): void => {
      if (state.dragging) endDrag(e);
    };

    host.addEventListener('pointerdown', onPointerDown);
    host.addEventListener('pointermove', onPointerMove);
    host.addEventListener('pointerup', endDrag);
    host.addEventListener('pointerleave', onPointerLeave);

    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      // Freeze the projection for the duration of a modal transform; a zoom would move the pivot
      // and the plane under the cursor mid-drag.
      if (propsRef.current.lockCamera) return;
      if (state.mode === '3d') {
        const factor = Math.exp(e.deltaY * 0.0015);
        // Never back out through a wall: the limit depends on the yaw.
        state.orbit.distance = clampOrbitDistance(state.orbit.yaw, state.orbit.distance * factor);
      } else if (state.mode === '2.5d') {
        // Continuous zoom in px per rig unit: 2.5D is not the integer 256px composite, so it
        // can scale smoothly. Clamped to the same range the 2D canvas scale covers.
        const minPpu = (MIN_CANVAS_SCALE * 256) / 26;
        const maxPpu = (MAX_CANVAS_SCALE * 256) / 26;
        const factor = Math.exp(-e.deltaY * 0.0015);
        state.pxPerUnit = Math.max(minPpu, Math.min(maxPpu, state.pxPerUnit * factor));
      } else {
        // Discrete integer steps: a fractional scale would resample the art and destroy the
        // "every art pixel is a whole block of screen pixels" property.
        wheelAccum.current += e.deltaY;
        const step = e.deltaY === 0 ? 0 : -Math.sign(e.deltaY);
        const next = (): number =>
          Math.max(MIN_CANVAS_SCALE, Math.min(MAX_CANVAS_SCALE, Math.round(state.canvas2d.scale) + step));
        if (Math.abs(e.deltaY) >= MAX_WHEEL_STEP) {
          state.canvas2d.scale = next();
          wheelAccum.current = 0;
        } else if (Math.abs(wheelAccum.current) >= MAX_WHEEL_STEP) {
          state.canvas2d.scale = next();
          wheelAccum.current -= Math.sign(wheelAccum.current) * MAX_WHEEL_STEP;
        }
      }
      state.render();
    };
    host.addEventListener('wheel', onWheel, { passive: false });

    const rect = host.getBoundingClientRect();
    resizeStage(state, Math.floor(rect.width), Math.floor(rect.height));
    state.render();

    return () => {
      ro.disconnect();
      host.removeEventListener('contextmenu', onContextMenu);
      host.removeEventListener('pointerdown', onPointerDown);
      host.removeEventListener('pointermove', onPointerMove);
      host.removeEventListener('pointerup', endDrag);
      host.removeEventListener('pointerleave', onPointerLeave);
      host.removeEventListener('wheel', onWheel);
      disposeStage(state);
      if (propsRef.current.apiRef?.current === api) propsRef.current.apiRef.current = null;
      if (stateRef.current === state) stateRef.current = null;
    };
  }, []);

  const prevModeRef = useRef<StageMode | null>(null);
  useEffect(() => {
    const state = stateRef.current;
    if (!state) return;
    const prev = prevModeRef.current;
    if (prev === props.mode) return;
    prevModeRef.current = props.mode;
    // setStageMode carries the zoom across the projection change, so 2D -> 2.5D -> 3D keeps
    // the character the same size on screen and the views read as the same picture.
    setStageMode(state, props.mode);
    state.render();
  }, [props.mode]);

  useEffect(() => {
    const state = stateRef.current;
    if (!state) return;
    state.render();
  }, [props.showGrid, props.mode]);

  useEffect(() => {
    const state = stateRef.current;
    if (!state) return;
    // The depth spread is a display control, so it has to be applied before the meshes are placed.
    state.depthScale = props.depth ?? 1;
    rebuildSprites(state, props.draw, props.atlases, props.showDepthDebug ?? false, {
      // 2D stays a flat, pixel-exact composite: the shipped editor's 2D mode has no depth.
      // 2.5D and 3D draw the same layers as displaced front/back shells (features/02).
      displace: props.mode !== '2d',
      index: props.index,
      relief: props.relief ?? 1,
      depthSpread: props.depthSpread,
    });
    rebuildBones(state, props.draw, props.showBones ?? true, props.selectedBone ?? null);
    state.render();
  }, [props.draw, props.atlases, props.showDepthDebug, props.showBones, props.selectedBone, props.mode, props.index, props.relief, props.depth, props.depthSpread]);

  useEffect(() => {
    const state = stateRef.current;
    if (!state) return;
    // Relief is a shader uniform on the displaced shells, so the slider redraws without
    // rebuilding a single layer.
    applyRelief(state, props.relief ?? 1);
    state.render();
  }, [props.relief]);

  useEffect(() => {
    const state = stateRef.current;
    if (!state) return;
    // Grid hue is a colour uniform on the room materials, like the shipped grid hue-shift setting.
    applyGridHue(state, props.gridHue ?? 0);
    state.render();
  }, [props.gridHue]);

  return (
    <div
      ref={hostRef}
      style={{ position: 'absolute', inset: 0, overflow: 'hidden', touchAction: 'none', background: '#11161d' }}
    />
  );
}


