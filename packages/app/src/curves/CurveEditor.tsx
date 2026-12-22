import { useEffect, useMemo, useRef, useState } from 'react';
import { evaluateScalar, type Channel, type Easing } from '@smack/core';
import { useEditor, RIG_CHANNELS } from '../editor/store';

const COLORS: Record<string, string> = {
  x: '#ff6b6b',
  y: '#5ad48a',
  z: '#6fa8ff',
  depthOffset: '#ffd166',
  scaleX: '#c792ea',
  scaleY: '#7fd1ff',
  scaleZ: '#f78fb3',
};

const SCALARS = RIG_CHANNELS.filter((c) => c !== 'rotationQuat') as Exclude<Channel, 'rotationQuat'>[];

/** Curve view for the selected bone. Draws each scalar channel normalised together, with
 *  keys and the selected key marker. Editing is done with the easing presets, which write
 *  the same Easing the exporter bakes. */
export function CurveEditor() {
  const track = useEditor((s) => s.rigTrack());
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const apply = useEditor((s) => s.setSelectedEasing);
  const [channel, setChannel] = useState<Channel | ''>('');
  const [speed, setSpeed] = useState(false);
  const [handles, setHandles] = useState({ x1: 0.25, y1: 0, x2: 0.75, y2: 1 });
  const setSelectedEasing = (easing: Easing) => apply(easing, channel || undefined);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const boneIndex = selection[0]?.boneIndex ?? track?.bones[0]?.boneIndex ?? 0;
  const bone = useMemo(() => track?.bones.find((b) => b.boneIndex === boneIndex) ?? null, [track, boneIndex]);
  const numFrames = doc?.numFrames ?? 1;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !bone) return;
    const width = canvas.clientWidth || 800;
    const height = 260;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#11161d';
    ctx.fillRect(0, 0, width, height);

    const padX = 40;
    const padY = 20;
    const w = width - padX * 2;
    const h = height - padY * 2;
    const xFor = (f: number) => padX + (f / Math.max(1, numFrames - 1)) * w;

    ctx.strokeStyle = '#1e2833';
    for (let i = 0; i <= 4; i++) {
      const y = padY + (i / 4) * h;
      ctx.beginPath();
      ctx.moveTo(padX, y);
      ctx.lineTo(width - padX, y);
      ctx.stroke();
    }
    ctx.fillStyle = '#7f8c9b';
    ctx.font = '10px ui-monospace, monospace';
    for (let f = 0; f < numFrames; f += Math.max(1, Math.round(numFrames / 10))) {
      ctx.fillText(String(f), xFor(f) - 4, height - 6);
    }

    // normalise each channel over its own range
    const series = SCALARS.filter(c => !channel || c === channel).map((channel) => {
      const keys = bone[channel];
      const values: number[] = [];
      for (let f = 0; f < numFrames; f++) values.push(evaluateScalar(keys, f, 0));
      if (speed) {
        for (let f = values.length - 1; f > 0; f--) values[f] = values[f]! - values[f-1]!;
        values[0] = 0;
      }
      const min = Math.min(...values);
      const max = Math.max(...values);
      return { channel, keys, values, min, max };
    });

    for (const s of series) {
      const span = s.max - s.min || 1;
      ctx.strokeStyle = COLORS[s.channel] ?? '#888';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      s.values.forEach((v, f) => {
        const y = padY + h - ((v - s.min) / span) * h;
        if (f === 0) ctx.moveTo(xFor(f), y);
        else ctx.lineTo(xFor(f), y);
      });
      ctx.stroke();
      ctx.fillStyle = COLORS[s.channel] ?? '#888';
      for (const k of s.keys) {
        const y = padY + h - ((k.value - s.min) / span) * h;
        ctx.beginPath();
        ctx.arc(xFor(k.frame), y, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const sel = selection[0];
    if (sel) {
      ctx.strokeStyle = '#ffd166';
      ctx.beginPath();
      ctx.moveTo(xFor(sel.frame), padY);
      ctx.lineTo(xFor(sel.frame), padY + h);
      ctx.stroke();
    }
  }, [doc, bone, numFrames, selection, speed, channel]);

  if (!bone) return <div className="panel-body muted">no rig</div>;

  return (
    <div className="curves">
      <div className="ds-toolbar">
        <select aria-label="Curve channel" value={channel} onChange={e => setChannel(e.target.value as Channel | '')}>
          <option value="">All channels</option>
          {SCALARS.map(c => <option key={c}>{c}</option>)}
        </select>
        <button onClick={() => setSpeed(v => !v)}>{speed ? 'Velocity / frame' : 'Position'}</button>
        <span className="sep" />
        <button onClick={() => setSelectedEasing({ kind: 'linear' })} disabled={!selection.length}>linear</button>
        <button onClick={() => setSelectedEasing({ kind: 'step' })} disabled={!selection.length}>step</button>
        <button onClick={() => setSelectedEasing({ kind: 'hold' })} disabled={!selection.length}>hold</button>
        <button onClick={() => setSelectedEasing({ kind: 'bezier', x1: 0.25, y1: 0, x2: 0.75, y2: 1 })} disabled={!selection.length}>
          ease in-out
        </button>
        <span className="sep" />
        {(['x1', 'y1', 'x2', 'y2'] as const).map(key => (
          <label key={key}>{key}
            <input type="number" step={0.05} style={{width: 55}} value={handles[key]}
              onChange={e => {
                const n = e.target.valueAsNumber;
                if (Number.isFinite(n)) setHandles({ ...handles, [key]: key.startsWith('x') ? Math.min(1, Math.max(0, n)) : n });
              }} />
          </label>
        ))}
        <button disabled={!selection.length} onClick={() => setSelectedEasing({kind: 'bezier', ...handles})}>Apply curve</button>
      </div>
      <canvas ref={canvasRef} className="curve-canvas" />
    </div>
  );
}
