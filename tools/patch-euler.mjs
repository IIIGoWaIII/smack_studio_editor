import { readFileSync, writeFileSync } from 'node:fs';

const p = 'packages/core/src/rig.ts';
let t = readFileSync(p, 'utf8');

if (!t.includes('composeUE')) {
  t += `

/**
 * The shipped rig stores one quaternion plus a redundant euler triple. The editor's rotation
 * modes map to UE axes: roll (in-plane) about Y, pitch (tilt) about X, yaw (spin) about Z, and
 * UE composes rotators as Rz(yaw) * Ry(roll) * Rx(pitch). These helpers let the UI edit tilt and
 * spin without losing the other two angles.
 */
export function composeUE(tiltDeg: number, rollDeg: number, spinDeg: number): Quat {
  const half = (d: number): number => (d * DEG) / 2;
  const qx = { x: Math.sin(half(tiltDeg)), y: 0, z: 0, w: Math.cos(half(tiltDeg)) };
  const qy = { x: 0, y: Math.sin(half(rollDeg)), z: 0, w: Math.cos(half(rollDeg)) };
  const qz = { x: 0, y: 0, z: Math.sin(half(spinDeg)), w: Math.cos(half(spinDeg)) };
  return normalizeQuat(mulQuat(mulQuat(qz, qy), qx));
}

/** Decompose a render-space quaternion back to UE tilt/roll/spin degrees. */
export function decomposeUE(render: Quat): { tilt: number; roll: number; spin: number } {
  // Render axes were produced by (x, z, -y); invert that mapping first.
  const q = normalizeQuat({ x: render.x, y: -render.z, z: render.y, w: render.w });
  const sinp = 2 * (q.w * q.x + q.y * q.z);
  const pitch = Math.asin(Math.max(-1, Math.min(1, sinp)));
  const roll = Math.atan2(2 * (q.w * q.y - q.z * q.x), 1 - 2 * (q.x * q.x + q.y * q.y));
  const yaw = Math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z));
  return { tilt: pitch / DEG, roll: roll / DEG, spin: yaw / DEG };
}
`;
}

writeFileSync(p, t);
console.log('euler helpers:', t.includes('composeUE'));
