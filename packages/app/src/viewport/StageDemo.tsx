import type { ReactElement } from 'react';
import { useEffect, useMemo, useState } from 'react';
import type { FrameDraw, FrameDrawOptions } from '@smack/core';
import { drawBounds, keyframeFrames } from '@smack/core';
import {
  drawFrame,
  loadCharacter,
  resolveCharacterSource,
  type LoadedCharacter,
} from '../loader';
import { Stage } from './Stage';
import type { StageMode } from './stageCore';

const DEFAULT_OPTIONS: FrameDrawOptions = {
  canvasSize: 24.8,
  canvasCenterX: 0.63,
  canvasCenterY: 1.44,
  parentTip: true,
  extraRotationDeg: 0,
  depthScale: 0.1,
  side: 0,
  kind: 'albedo',
  tween: true,
  restPose: true,
};

/**
 * Dev harness for the viewport. Not imported by the app; mount manually when needed.
 */
export function StageDemo(): ReactElement {
  const [loaded, setLoaded] = useState<LoadedCharacter | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<StageMode>('2d');
  const [frame, setFrame] = useState(0);
  const [showBones, setShowBones] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [showDepthDebug, setShowDepthDebug] = useState(false);
  const [selectedBone, setSelectedBone] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    resolveCharacterSource()
      .then((source) => {
        const pick = source.characters.includes('Ari') ? 'Ari' : (source.characters[0] ?? 'Ari');
        return loadCharacter(source, pick);
      })
      .then((next) => {
        if (!cancelled) {
          setLoaded(next);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const animation = useMemo(() => {
    if (!loaded) return null;
    return loaded.project.animations.find((a) => a.name === 'Idle') ?? loaded.project.animations[0] ?? null;
  }, [loaded]);

  const keys = useMemo(() => (animation ? keyframeFrames(animation) : []), [animation]);
  const frameCount = animation?.numFrames ?? 1;

  const draw: FrameDraw | null = useMemo(() => {
    if (!loaded || !animation) return null;
    return drawFrame(loaded, animation, frame, DEFAULT_OPTIONS);
  }, [loaded, animation, frame]);

  const bounds = useMemo(() => (draw ? drawBounds(draw) : null), [draw]);

  return (
    <div style={{ position: 'fixed', inset: 0, display: 'grid', gridTemplateRows: 'auto 1fr', background: '#11161d', color: '#d7e3ef', fontFamily: 'sans-serif' }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '8px 12px', borderBottom: '1px solid #2a3441', flexWrap: 'wrap' }}>
        <strong>Stage Demo</strong>
        <label>
          Mode{' '}
          <select value={mode} onChange={(e) => setMode(e.target.value as StageMode)}>
            <option value="2d">2d</option>
            <option value="3d">3d</option>
          </select>
        </label>
        <label>
          Frame{' '}
          <input
            type="range"
            min={0}
            max={Math.max(0, frameCount - 1)}
            value={Math.min(frame, Math.max(0, frameCount - 1))}
            onChange={(e) => setFrame(Number(e.target.value))}
          />
          <span style={{ marginLeft: 6 }}>{frame}</span>
        </label>
        <label><input type="checkbox" checked={showBones} onChange={(e) => setShowBones(e.target.checked)} /> bones</label>
        <label><input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} /> grid</label>
        <label><input type="checkbox" checked={showDepthDebug} onChange={(e) => setShowDepthDebug(e.target.checked)} /> depth debug</label>
        <span style={{ opacity: 0.75 }}>
          {loaded ? loaded.name : 'loading...'} {animation ? `· ${animation.name}` : ''} {keys.length ? `· ${keys.length} keys` : ''}
          {bounds ? ` · y ${bounds.minY.toFixed(1)}..${bounds.maxY.toFixed(1)}` : ''}
          {selectedBone !== null ? ` · bone ${selectedBone}` : ''}
        </span>
        {error ? <span style={{ color: '#ff8a8a' }}>{error}</span> : null}
      </div>
      <div style={{ position: 'relative', minHeight: 0 }}>
        <Stage
          draw={draw}
          atlases={loaded?.atlases ?? []}
          mode={mode}
          showBones={showBones}
          showGrid={showGrid}
          showDepthDebug={showDepthDebug}
          selectedBone={selectedBone}
          onSelectBone={setSelectedBone}
        />
      </div>
    </div>
  );
}
