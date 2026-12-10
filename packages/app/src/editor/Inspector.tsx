import { useMemo } from 'react';
import type { Channel } from '@smack/core';
import { composeEuler, decomposeEuler } from '@smack/core';
import { RIG_CHANNELS, useEditor } from './store';

interface Field {
  channel: Exclude<Channel, 'rotationQuat'>;
  label: string;
  step: number;
}

const FIELDS: Field[] = [
  { channel: 'x', label: 'x', step: 0.01 },
  { channel: 'y', label: 'y', step: 0.01 },
  { channel: 'z', label: 'z', step: 0.01 },
  { channel: 'scaleX', label: 'scale x', step: 0.01 },
  { channel: 'scaleY', label: 'scale y', step: 0.01 },
  { channel: 'depthOffset', label: 'depth order', step: 1 },
];

const DEG = 180 / Math.PI;

/** Numeric inspector for the selected key. Edits write one channel of one bone key. */
export function Inspector() {
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const track = useEditor((s) => s.rigTrack());
  const setSelectedValue = useEditor((s) => s.setSelectedValue);
  const setSelectedEasing = useEditor((s) => s.setSelectedEasing);
  const insertKey = useEditor((s) => s.insertKey);
  const frame = useEditor((s) => s.frame);
  const project = useEditor((s) => s.project);

  const ref = selection[0];
  const bone = useMemo(() => {
    if (!track || !ref || ref.boneIndex === undefined) return null;
    return track.bones.find((b) => b.boneIndex === ref.boneIndex) ?? null;
  }, [track, ref]);

  const valueAt = (channel: Channel): number | { x: number; y: number; z: number; w: number } | null => {
    if (!bone || !ref) return null;
    const keys = bone[channel] as { frame: number; value: number | { x: number; y: number; z: number; w: number } }[];
    const key = keys.find((k) => k.frame === ref.frame);
    if (!key) return null;
    return key.value;
  };

  // The key's easing lives on the segment ending at it, on every channel that has a key there.
  const currentEasing = (() => {
    if (!bone || !ref) return null;
    for (const channel of RIG_CHANNELS) {
      const keys = bone[channel] as { frame: number; easing?: { kind: string } }[];
      const key = keys.find((k) => k.frame === ref.frame);
      if (key?.easing) return key.easing.kind;
    }
    return null;
  })();

  const angles = (() => {
    const q = valueAt('rotationQuat');
    if (!q || typeof q === 'number') return null;
    const d = decomposeEuler(q);
    const r = (v: number): number => Math.round(v * 100) / 100;
    return { x: r(d.x), y: r(d.y), z: r(d.z) };
  })();

  const setAngle = (next: Partial<{ x: number; y: number; z: number }>) => {
    const base = angles ?? { x: 0, y: 0, z: 0 };
    const x2 = next.x ?? base.x;
    const y2 = next.y ?? base.y;
    const z2 = next.z ?? base.z;
    setSelectedValue('rotationQuat', composeEuler(x2, y2, z2));
  };

  if (!project) return <div className="panel-body muted">load a character</div>;

  return (
    <div className="inspector">
      <div className="ins-head">
        <strong>{bone ? project.animationRigs[0]?.bones.find((b) => b.boneIndex === ref?.boneIndex)?.name : 'no key'}</strong>
        {ref && (
          <span className="mono muted">
            {' '}{String(ref.frame).padStart(3, '0')}/{String(doc?.numFrames ?? 0).padStart(3, '0')}
          </span>
        )}
      </div>

      {!ref && (
        <div className="empty-state">
          <strong>No key selected</strong>
          <span className="small">Click a key in the dopesheet, or double-click a row to insert one.</span>
        </div>
      )}

      {ref && bone && (
        <>
          <section className="ins-card">
            <h3>Position (delta)</h3>
            {FIELDS.filter((f) => f.channel === 'x' || f.channel === 'y' || f.channel === 'z' || f.channel === 'depthOffset').map(
              (f) => (
                <label key={f.channel} className="ins-field">
                  <span>{f.label}</span>
                  <input
                    type="number"
                    step={f.step}
                    data-unkeyed={valueAt(f.channel) === null}
                    placeholder="not keyed"
                    value={typeof valueAt(f.channel) === 'number' ? Math.round((valueAt(f.channel) as number) * 1000) / 1000 : ''}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isFinite(n)) setSelectedValue(f.channel, n);
                    }}
                  />
                </label>
              ),
            )}
          </section>

          <section className="ins-card">
            <h3>Rotation (delta)</h3>
            <label className="ins-field">
              <span>x°</span>
              <input
                type="number"
                step={0.5}
                data-unkeyed={!angles}
                placeholder="not keyed"
                value={angles?.x ?? ''}
                onChange={(e) => {
                  const deg = Number(e.target.value);
                  if (Number.isFinite(deg)) setAngle({ x: deg });
                }}
              />
            </label>
            <label className="ins-field">
              <span>y° twist</span>
              <input
                type="number"
                step={0.5}
                data-unkeyed={!angles}
                placeholder="not keyed"
                value={angles?.y ?? ''}
                onChange={(e) => {
                  const deg = Number(e.target.value);
                  if (Number.isFinite(deg)) setAngle({ y: deg });
                }}
              />
            </label>
            <label className="ins-field">
              <span>z°</span>
              <input
                type="number"
                step={0.5}
                data-unkeyed={!angles}
                placeholder="not keyed"
                value={angles?.z ?? ''}
                onChange={(e) => {
                  const deg = Number(e.target.value);
                  if (Number.isFinite(deg)) setAngle({ z: deg });
                }}
              />
            </label>
            <div className="ins-easing">
              <span>Easing</span>
              <button className={currentEasing === 'linear' ? 'on' : ''} onClick={() => setSelectedEasing({ kind: 'linear' })}>linear</button>
              <button className={currentEasing === 'step' ? 'on' : ''} onClick={() => setSelectedEasing({ kind: 'step' })}>step</button>
              <button className={currentEasing === 'hold' ? 'on' : ''} onClick={() => setSelectedEasing({ kind: 'hold' })}>hold</button>
              <button className={currentEasing === 'bezier' ? 'on' : ''} onClick={() => setSelectedEasing({ kind: 'bezier', x1: 0.25, y1: 0, x2: 0.75, y2: 1 })}>
                ease in-out
              </button>
            </div>
          </section>

          <section className="ins-card">
            <h3>Scale</h3>
            {FIELDS.filter((f) => f.channel.startsWith('scale')).map((f) => (
              <label key={f.channel} className="ins-field">
                <span>{f.label}</span>
                <input
                  type="number"
                  step={f.step}
                  data-unkeyed={valueAt(f.channel) === null}
                  placeholder="not keyed"
                  value={typeof valueAt(f.channel) === 'number' ? Math.round((valueAt(f.channel) as number) * 1000) / 1000 : ''}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n)) setSelectedValue(f.channel, n);
                  }}
                />
              </label>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
