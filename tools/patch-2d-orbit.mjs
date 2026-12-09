import { readFileSync, writeFileSync } from 'node:fs';

const p = 'packages/app/src/viewport/stageCore.ts';
let t = readFileSync(p, 'utf8');

// 2D camera honours the orbit yaw/pitch, so the character can be turned crisply (a camera
// rotation cannot tear the layers, unlike rotating each bone's plane).
t = t.replace(
  `    state.ortho.left = -halfW + state.pan2d.x;
    state.ortho.right = halfW + state.pan2d.x;
    state.ortho.top = halfH + state.pan2d.y;
    state.ortho.bottom = -halfH + state.pan2d.y;
    state.ortho.near = -5000;
    state.ortho.far = 5000;
    state.ortho.position.set(0, 0, 100);
    state.ortho.rotation.set(0, 0, 0);
    state.ortho.up.set(0, 1, 0);
    state.ortho.updateProjectionMatrix();`,
  `    state.ortho.left = -halfW;
    state.ortho.right = halfW;
    state.ortho.top = halfH;
    state.ortho.bottom = -halfH;
    state.ortho.near = -5000;
    state.ortho.far = 5000;
    const d2 = 500;
    const cp2 = Math.cos(state.orbit.pitch);
    const sp2 = Math.sin(state.orbit.pitch);
    const cy2 = Math.cos(state.orbit.yaw);
    const sy2 = Math.sin(state.orbit.yaw);
    const tx2 = state.pan2d.x;
    const ty2 = state.pan2d.y;
    state.ortho.position.set(tx2 + sy2 * cp2 * d2, ty2 - sp2 * d2, cy2 * cp2 * d2);
    state.ortho.up.set(0, 1, 0);
    state.ortho.lookAt(tx2, ty2, 0);
    state.ortho.updateProjectionMatrix();`,
);

writeFileSync(p, t);
console.log('2d orbit camera:', t.includes('d2'));

// right-drag orbits in 2D
const s = 'packages/app/src/viewport/Stage.tsx';
let u = readFileSync(s, 'utf8');
u = u.replace(
  `        if (e.button === 1) {
          state.dragging = { kind: 'pan', x: e.clientX, y: e.clientY, button: e.button };
          host.setPointerCapture(e.pointerId);
        }`,
  `        if (e.button === 1) {
          state.dragging = { kind: 'pan', x: e.clientX, y: e.clientY, button: e.button };
          host.setPointerCapture(e.pointerId);
        } else if (e.button === 2) {
          state.dragging = { kind: 'orbit', x: e.clientX, y: e.clientY, button: e.button };
          host.setPointerCapture(e.pointerId);
        }`,
);
writeFileSync(s, u);
console.log('right-drag orbit in 2d:', u.includes("e.button === 2") );
