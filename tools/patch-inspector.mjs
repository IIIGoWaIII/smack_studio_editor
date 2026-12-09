import { readFileSync, writeFileSync } from 'node:fs';

const p = 'packages/app/src/editor/Inspector.tsx';
let t = readFileSync(p, 'utf8');

t = t.replace("import type { Channel } from '@smack/core';", "import type { Channel } from '@smack/core';\nimport { composeUE, decomposeUE } from '@smack/core';");

t = t.replace(
  `  const rotation = (() => {
    const q = valueAt('rotationQuat');
    if (!q || typeof q === 'number') return null;
    const angle = (2 * Math.atan2(q.z, q.w)) * DEG;
    return Math.round(angle * 100) / 100;
  })();`,
  `  const angles = (() => {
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
  };`,
);

t = t.replace(
  `            <label className="ins-field">
              <span>rotation°</span>
              <input
                type="number"
                step={0.5}
                value={rotation ?? ''}
                onChange={(e) => {
                  const deg = Number(e.target.value);
                  if (!Number.isFinite(deg)) return;
                  const rad = deg / DEG / 2;
                  setSelectedValue('rotationQuat', { x: 0, y: 0, z: Math.sin(rad), w: Math.cos(rad) });
                }}
              />
            </label>`,
  `            <label className="ins-field">
              <span>rotation°</span>
              <input
                type="number"
                step={0.5}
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
                value={angles?.spin ?? ''}
                onChange={(e) => {
                  const deg = Number(e.target.value);
                  if (Number.isFinite(deg)) setAngle({ spin: deg });
                }}
              />
            </label>`,
);

writeFileSync(p, t);
console.log('inspector euler:', t.includes('setAngle'));
