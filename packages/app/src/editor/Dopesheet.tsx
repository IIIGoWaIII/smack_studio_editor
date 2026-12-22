import { useEffect, useMemo, useRef, useState } from 'react';
import type { Channel, KeyRef } from '@smack/core';
import { useEditor, RIG_CHANNELS } from './store';

const ROW_H = 24;
const PAD_LEFT = 132;
const PAD_RIGHT = 16;
const RULER_H = 22;

interface DragState {
  boneIndex: number;
  frame: number;
  startFrame: number;
  startX: number;
  moved: boolean;
}

/** Per-bone dopesheet. One row per bone; a key is (bone, frame) and carries every channel
 *  that has a key on that frame, which is the per-bone model from features/06. */
export function Dopesheet() {
  const doc = useEditor((s) => s.doc);
  const frame = useEditor((s) => s.frame);
  const selection = useEditor((s) => s.selection);
  const project = useEditor((s) => s.project);
  const rows = useMemo(() => {
    const rig = project?.animationRigs[0];
    if (!rig) return [];
    return [...rig.bones]
      .sort((a, b) => a.boneIndex - b.boneIndex)
      .map((b) => ({ boneIndex: b.boneIndex, name: b.name, parentIndex: b.parentIndex, depth: b.depth }));
  }, [project]);
  const keysAt = useEditor((s) => s.keysAt);
  const setFrame = useEditor((s) => s.setFrame);
  const select = useEditor((s) => s.select);
  const toggleSelect = useEditor((s) => s.toggleSelect);
  const moveSelected = useEditor((s) => s.moveSelected);
  const insertKey = useEditor((s) => s.insertKey);
  const deleteSelected = useEditor((s) => s.deleteSelected);
  const duplicateSelected = useEditor((s) => s.duplicateSelected);

  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ w: 800, h: 320 });
  const [drag, setDrag] = useState<DragState | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const [hover, setHover] = useState<{ boneIndex: number; frame: number } | null>(null);

  const track = useEditor((s) => s.rigTrack());
  const framesByBone = useMemo(() => {
    const map = new Map<number, number[]>();
    if (!track) return map;
    for (const bone of track.bones) {
      const frames = new Set<number>();
      for (const channel of RIG_CHANNELS) {
        for (const k of bone[channel] as { frame: number }[]) frames.add(k.frame);
      }
      map.set(bone.boneIndex, [...frames].sort((a, b) => a - b));
    }
    return map;
  }, [track, doc]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const measure = () => setSize({ w: host.clientWidth, h: host.clientHeight });
    const ro = new ResizeObserver(measure);
    ro.observe(host);
    measure();
    return () => ro.disconnect();
  }, []);

  // Rows shrink to fit instead of running under the window edge: the shipped editor shows every rig
  // row at once, and a silently clipped bone reads as a missing track.
  const width = size.w;
  const numFrames = doc?.numFrames ?? 1;
  const rowH = Math.max(16, Math.min(ROW_H, Math.floor((size.h - RULER_H - 6) / Math.max(1, rows.length))));
  const trackWidth = Math.max(120, width - PAD_LEFT - PAD_RIGHT);
  const xForFrame = (f: number) => PAD_LEFT + (f / Math.max(1, numFrames - 1)) * trackWidth;
  const frameForX = (x: number) => Math.round(((x - PAD_LEFT) / trackWidth) * (numFrames - 1));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const h = RULER_H + rows.length * rowH + 6;
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(h * dpr));
    canvas.style.width = `${width}px`;
    canvas.style.height = `${h}px`;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, h);

    // ruler
    ctx.fillStyle = '#141a22';
    ctx.fillRect(0, 0, width, RULER_H);
    ctx.strokeStyle = '#26303c';
    ctx.beginPath();
    ctx.moveTo(0, RULER_H + 0.5);
    ctx.lineTo(width, RULER_H + 0.5);
    ctx.stroke();
    const step = numFrames > 240 ? 20 : numFrames > 120 ? 10 : numFrames > 60 ? 5 : 1;
    ctx.fillStyle = '#7f8c9b';
    ctx.font = '10px ui-monospace, monospace';
    for (let f = 0; f < numFrames; f += step) {
      const x = xForFrame(f);
      ctx.fillRect(x, RULER_H - 4, 1, 4);
      if (step > 1 || numFrames < 40) ctx.fillText(String(f), x + 2, 10);
    }

    rows.forEach((row, i) => {
      const y = RULER_H + i * rowH;
      ctx.fillStyle = i % 2 ? '#171e27' : '#151b23';
      ctx.fillRect(0, y, width, rowH);
      ctx.fillStyle = '#a4b0bf';
      ctx.font = '12px system-ui, "Segoe UI", sans-serif';
      ctx.fillText(row.name, 8, y + rowH / 2 + 4);
      // key diamonds
      for (const kf of framesByBone.get(row.boneIndex) ?? []) {
        const x = xForFrame(kf);
        const selected = selection.some((r) => r.boneIndex === row.boneIndex && r.frame === kf);
        const r = Math.min(5, rowH / 2 - 1);
        ctx.beginPath();
        ctx.moveTo(x, y + rowH / 2 - r);
        ctx.lineTo(x + r, y + rowH / 2);
        ctx.lineTo(x, y + rowH / 2 + r);
        ctx.lineTo(x - r, y + rowH / 2);
        ctx.closePath();
        ctx.fillStyle = selected ? '#ffd166' : '#6fb3ff';
        ctx.fill();
        if (selected) {
          ctx.strokeStyle = '#fff';
          ctx.stroke();
        }
      }
      ctx.strokeStyle = '#1d2530';
      ctx.beginPath();
      ctx.moveTo(0, y + rowH + 0.5);
      ctx.lineTo(width, y + rowH + 0.5);
      ctx.stroke();
    });

    // playhead
    const px = xForFrame(frame);
    ctx.strokeStyle = '#ff5d5d';
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, h);
    ctx.stroke();

    if (hover) {
      const y = RULER_H + rows.findIndex((r) => r.boneIndex === hover.boneIndex) * rowH;
      if (y >= RULER_H) {
        ctx.strokeStyle = 'rgba(255,255,255,0.18)';
        ctx.strokeRect(xForFrame(hover.frame) - 4, y + 3, 8, rowH - 6);
      }
    }
  }, [width, rowH, rows, framesByBone, selection, frame, numFrames, drag, hover]);

  const hit = (x: number, y: number): { boneIndex: number; frame: number } | null => {
    if (y < RULER_H) return null;
    const rowIndex = Math.floor((y - RULER_H) / rowH);
    const row = rows[rowIndex];
    if (!row) return null;
    const keys = framesByBone.get(row.boneIndex) ?? [];
    for (const kf of keys) {
      if (Math.abs(xForFrame(kf) - x) <= 6) return { boneIndex: row.boneIndex, frame: kf };
    }
    return null;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (y < RULER_H) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setScrubbing(true);
      setFrame(frameForX(x));
      return;
    }
    const h = hit(x, y);
    const rowIndex = Math.floor((y - RULER_H) / rowH);
    const row = rows[rowIndex];
    if (!h || !row) {
      if (row) {
        select([]);
        setFrame(frameForX(x));
      }
      return;
    }
    const tl = track?.timelineId ?? 0;
    const ref: KeyRef = { timelineId: tl, boneIndex: h.boneIndex, frame: h.frame };
    setFrame(h.frame);
    if (e.shiftKey) toggleSelect(ref);
    else if (!selection.some((r) => r.boneIndex === h.boneIndex && r.frame === h.frame)) select([ref]);
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ boneIndex: h.boneIndex, frame: h.frame, startFrame: h.frame, startX: x, moved: false });
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (scrubbing) {
      setFrame(frameForX(x));
      return;
    }
    if (drag) {
      const delta = frameForX(x) - frameForX(drag.startX);
      if (delta !== 0 && !drag.moved) setDrag({ ...drag, moved: true });
      const row = rows.findIndex((r) => r.boneIndex === drag.boneIndex);
      setHover({ boneIndex: drag.boneIndex, frame: Math.max(0, Math.min(numFrames - 1, drag.frame + delta)) });
      void row;
      return;
    }
    setHover(hit(x, y));
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (scrubbing) {
      setScrubbing(false);
      return;
    }
    if (!drag) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const delta = frameForX(e.clientX - rect.left) - frameForX(drag.startX);
    if (delta !== 0) moveSelected(delta);
    setDrag(null);
    setHover(null);
  };

  const onDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const rowIndex = Math.floor((y - RULER_H) / rowH);
    const row = rows[rowIndex];
    if (!row) return;
    setFrame(frameForX(x));
    insertKey(row.boneIndex, Math.max(0, Math.min(numFrames - 1, frameForX(x))));
  };

  return (
    <div className="dopesheet">
      <div className="ds-body" ref={hostRef}>
        <canvas
          ref={canvasRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => { setDrag(null); setScrubbing(false); setHover(null); }}
          onPointerLeave={() => setHover(null)}
          onDoubleClick={onDoubleClick}
        />
      </div>
    </div>
  );
}

export type { Channel };

/** Selection actions, rendered in the workspace tab strip so the timeline keeps its height for
 *  key rows instead of stacking a second toolbar under the tabs. */
export function DopesheetActions() {
  const selection = useEditor((s) => s.selection);
  const deleteSelected = useEditor((s) => s.deleteSelected);
  const duplicateSelected = useEditor((s) => s.duplicateSelected);
  return (
    <div className="tab-actions">
      <span className="muted small">
        {selection.length ? `${selection.length} selected` : 'drag keys to move, double-click to insert'}
      </span>
      <button onClick={deleteSelected} disabled={!selection.length}>delete</button>
      <button onClick={() => duplicateSelected(1)} disabled={!selection.length}>dup +1</button>
      <button onClick={() => duplicateSelected(5)} disabled={!selection.length}>dup +5</button>
    </div>
  );
}
