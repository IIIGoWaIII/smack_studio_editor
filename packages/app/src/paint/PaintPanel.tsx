import { useEffect, useMemo, useRef, useState } from 'react';
import type { CharacterProject, TextureEntry, TextureIndex } from '@smack/core';
import { textureName } from '@smack/core';
import type * as THREE from 'three';

type Target = 'depth' | 'albedo';
type Tool = 'brush' | 'erase' | 'fill' | 'eyedropper';

export interface PaintPanelProps {
  project: CharacterProject;
  index: TextureIndex;
  onPaint(): void;
  atlases: readonly THREE.Texture[];
}

const VIEW = 384;

export function PaintPanel({ project, index, atlases, onPaint }: PaintPanelProps) {
  function commit(dest = entry) {
    const img = imageRef.current;
    if (!img || !dest) return;
    const texture = atlases[dest.atlasIndex];
    if (!texture || dest.w !== img.width || dest.h !== img.height) {
      window.alert('Cannot paint a missing or differently sized cell.');
      return;
    }
    const source = texture.source.data as ImageBitmap | HTMLCanvasElement;
    const page = source instanceof HTMLCanvasElement ? source : document.createElement('canvas');
    if (!(source instanceof HTMLCanvasElement)) {
      page.width = source.width;
      page.height = source.height;
      page.getContext('2d')!.drawImage(source, 0, 0);
      texture.image = page;
      source.close();
    }
    page.getContext('2d')!.putImageData(img, dest.x, dest.y);
    texture.needsUpdate = true;
    onPaint();
  }
  const layers = project.animationRigs[0]?.animationRigLayers ?? [];
  const [layerId, setLayerId] = useState(layers[0]?.uniqueId ?? '');
  const [config, setConfig] = useState(0);
  const [side, setSide] = useState<0 | 1>(0);
  const [target, setTarget] = useState<Target>('depth');
  const [tool, setTool] = useState<Tool>('brush');
  const [size, setSize] = useState(18);
  const [opacity, setOpacity] = useState(0.6);
  const [falloff, setFalloff] = useState(1.6);
  const [value, setValue] = useState(180);
  const [color, setColor] = useState('#ffffff');

  const layer = useMemo(() => layers.find((l) => l.uniqueId === layerId) ?? layers[0], [layers, layerId]);
  const configs = layer?.configurationList.length ?? 1;

  const entry: TextureEntry | null = useMemo(() => {
    if (!layer) return null;
    const kind = target === 'depth' ? 'depth' : 'albedo';
    return index.byName.get(textureName(layer.uniqueId, Math.min(config, configs - 1), kind, side)) ?? null;
  }, [layer, index, config, configs, side, target]);

  const imageRef = useRef<ImageData | null>(null);
  const undoRef = useRef<ImageData[]>([]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const paintingRef = useRef(false);
  const [dirty, setDirty] = useState(0);

  useEffect(() => {
    paintingRef.current = false;
    undoRef.current = [];
    if (!entry) {
      imageRef.current = null;
      setDirty((n) => n + 1);
      return;
    }
    const bitmap = atlases[entry.atlasIndex]?.source.data as ImageBitmap | undefined;
    if (!bitmap) return;
    const c = document.createElement('canvas');
    c.width = entry.w;
    c.height = entry.h;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(bitmap, entry.x, entry.y, entry.w, entry.h, 0, 0, entry.w, entry.h);
    imageRef.current = ctx.getImageData(0, 0, entry.w, entry.h);
    undoRef.current = [];
    setDirty((n) => n + 1);
  }, [entry, atlases]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const img = imageRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.width = img.width;
    canvas.height = img.height;
    ctx.putImageData(img, 0, 0);

  }, [dirty, entry]);

  const snapshot = () => {
    const img = imageRef.current;
    if (!img) return;
    undoRef.current.push(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height));
    if (undoRef.current.length > 12) undoRef.current.shift();
  };

  const cellPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const img = imageRef.current;
    if (!img) return null;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * img.width);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * img.height);
    return { x, y };
  };

  const stamp = (cx: number, cy: number) => {
    const img = imageRef.current;
    if (!img) return;
    const d = img.data;
    const r = size / 2;
    const [cr, cg, cb] = hexToRgb(color);
    for (let y = Math.max(0, cy - size); y < Math.min(img.height, cy + size); y++) {
      for (let x = Math.max(0, cx - size); x < Math.min(img.width, cx + size); x++) {
        const dist = Math.hypot(x - cx, y - cy);
        if (dist > r) continue;
        const fall = Math.pow(Math.max(0, 1 - dist / r), falloff) * opacity;
        const p = (y * img.width + x) * 4;
        if (target === 'depth') {
          const cur = d[p]!;
          const next = tool === 'erase' ? cur * (1 - fall) : cur * (1 - fall) + value * fall;
          d[p] = next;
          d[p + 1] = next;
          d[p + 2] = next;
          d[p + 3] = 255;
        } else if (tool === 'erase') {
          d[p + 3] = d[p + 3]! * (1 - fall);
        } else {
          d[p] = d[p]! * (1 - fall) + cr * fall;
          d[p + 1] = d[p + 1]! * (1 - fall) + cg * fall;
          d[p + 2] = d[p + 2]! * (1 - fall) + cb * fall;
          d[p + 3] = Math.max(d[p + 3]!, 255 * fall);
        }
      }
    }
    setDirty((n) => n + 1);
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const img = imageRef.current;
    const p = cellPoint(e);
    if (!img || !p) return;
    if (tool === 'eyedropper') {
      const idx = (p.y * img.width + p.x) * 4;
      if (target === 'depth') setValue(Math.round(img.data[idx]!));
      else setColor(rgbToHex(img.data[idx]!, img.data[idx + 1]!, img.data[idx + 2]!));
      return;
    }
    snapshot();
    if (tool === 'fill') {
      const [cr, cg, cb] = hexToRgb(color);
      for (let i = 0; i < img.data.length; i += 4) {
        if (target === 'depth') {
          img.data[i] = value;
          img.data[i + 1] = value;
          img.data[i + 2] = value;
          img.data[i + 3] = 255;
        } else {
          img.data[i] = cr;
          img.data[i + 1] = cg;
          img.data[i + 2] = cb;
          img.data[i + 3] = 255;
        }
      }
      commit();
      setDirty((n) => n + 1);
      return;
    }
    paintingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    stamp(p.x, p.y);
  };

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!paintingRef.current) return;
    const p = cellPoint(e);
    if (p) stamp(p.x, p.y);
  };

  const onUp = () => {
    if (paintingRef.current) commit();
    paintingRef.current = false;
  };

  const undo = () => {
    const prev = undoRef.current.pop();
    if (!prev) return;
    imageRef.current = prev;
    commit();
    setDirty((n) => n + 1);
  };

  const copyToOtherSide = () => {
    if (!layer || target !== 'depth') return;
    const other = index.byName.get(textureName(layer.uniqueId, Math.min(config, configs - 1), 'depth', side === 0 ? 1 : 0));
    if (!other) return;
    commit(other);
  };

  const reset = () => {
    const img = imageRef.current;
    if (!img) return;
    snapshot();
    for (let i = 0; i < img.data.length; i += 4) {
      img.data[i] = 0;
      img.data[i + 1] = 0;
      img.data[i + 2] = 0;
      img.data[i + 3] = target === 'depth' ? 255 : 0;
    }
    commit();
    setDirty((n) => n + 1);
  };

  return (
    <div className="paint">
      <div className="ds-toolbar">
        <select value={layerId} onChange={(e) => { setLayerId(e.target.value); setConfig(0); }}>
          {layers.map((l) => (
            <option key={l.uniqueId} value={l.uniqueId}>{l.name}</option>
          ))}
        </select>
        <select value={config} onChange={(e) => setConfig(Number(e.target.value))}>
          {Array.from({ length: configs }, (_, i) => (
            <option key={i} value={i}>config {i}</option>
          ))}
        </select>
        <select value={side} onChange={(e) => setSide(Number(e.target.value) === 1 ? 1 : 0)}>
          <option value={0}>front</option>
          <option value={1}>back</option>
        </select>
        <select value={target} onChange={(e) => setTarget(e.target.value === 'albedo' ? 'albedo' : 'depth')}>
          <option value="depth">depth</option>
          <option value="albedo">albedo</option>
        </select>
        <span className="sep" />
        {(['brush', 'erase', 'fill', 'eyedropper'] as Tool[]).map((t) => (
          <button key={t} className={tool === t ? 'on' : ''} onClick={() => setTool(t)}>{t}</button>
        ))}
        <span className="sep" />
        <button onClick={undo}>undo</button>
        <button onClick={reset}>reset</button>
        <button onClick={copyToOtherSide} disabled={target !== 'depth'}>copy F↔B</button>
      </div>

      <div className="paint-body">
        <div className="paint-view">
          {entry ? (
            <canvas
              ref={canvasRef}
              style={{ width: VIEW, height: VIEW, imageRendering: 'pixelated', cursor: 'crosshair' }}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp} onLostPointerCapture={onUp}
            />
          ) : (
            <div className="muted">no {target} texture for this layer/config/side</div>
          )}
        </div>
        <div className="paint-controls">
          <label>size <input type="range" min={2} max={64} value={size} onChange={(e) => setSize(Number(e.target.value))} /></label>
          <label>opacity <input type="range" min={0.05} max={1} step={0.05} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} /></label>
          <label>falloff <input type="range" min={0.3} max={4} step={0.1} value={falloff} onChange={(e) => setFalloff(Number(e.target.value))} /></label>
          {target === 'depth' ? (
            <label>value <input type="range" min={0} max={255} value={value} onChange={(e) => setValue(Number(e.target.value))} />
              <span className="muted">{value}</span>
            </label>
          ) : (
            <label>colour <input type="color" value={color} onChange={(e) => setColor(e.target.value)} /></label>
          )}
          <p className="muted small">
            Finished strokes update the atlas for preview and export.
          </p>
        </div>
      </div>
    </div>
  );
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}
