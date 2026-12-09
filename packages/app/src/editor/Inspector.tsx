import { useMemo } from 'react';
import type { Channel } from '@smack/core';
import { composeUE, decomposeUE } from '@smack/core';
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
  { channel: 'scaleZ', label: 'scale z', step: 0.01 },
  { channel: 'depthOffset', label: 'depth', step: 1 },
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
    const d = decomposeUE(q);
    const r = (v: number): number => Math.round(v * 100) / 100;
    return { tilt: r(d.tilt), roll: r(d.roll), spin: r(d.spin) };
  })();

  const setAngle = (next: Partial<{ tilt: number; roll: number; spin: number }>) => {
    const base = angles ?? { tilt: 0, roll: 0, spin: 0 };
    const t2 = next.tilt ?? base.tilt;
    const r2 = next.roll ?? base.roll;
    const s2 = next.spin ?? base.spin;
    setSelectedValue('rotationQuat', composeUE(t2, r2, s2));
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
            <h3>Position</h3>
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
            <h3>Rotation</h3>
            <label className="ins-field">
              <span>rotation°</span>
              <input
                type="number"
                step={0.5}
                data-unkeyed={!angles}
                placeholder="not keyed"
                value={angles?.roll ?? ''}
                onChange={(e) => {
                  const deg = Number(e.target.value);
                  if (Number.isFinite(deg)) setAngle({ roll: deg });
                }}
              />
            </label>
            <label className="ins-field">
              <span>tilt°</span>
              <input
                type="number"
                step={0.5}
                data-unkeyed={!angles}
                placeholder="not keyed"
                value={angles?.tilt ?? ''}
                onChange={(e) => {
                  const deg = Number(e.target.value);
                  if (Number.isFinite(deg)) setAngle({ tilt: deg });
                }}
              />
            </label>
            <label className="ins-field">
              <span>spin°</span>
              <input
                type="number"
                step={0.5}
                data-unkeyed={!angles}
                placeholder="not keyed"
                value={angles?.spin ?? ''}
                onChange={(e) => {
                  const deg = Number(e.target.value);
                  if (Number.isFinite(deg)) setAngle({ spin: deg });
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
