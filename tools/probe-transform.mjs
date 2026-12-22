// Drives G/R/S through the real DOM and reports the document channels before and after.
// usage: node tools/probe-transform.mjs http://localhost:5274/
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const url = process.argv[2] ?? 'http://localhost:5274/';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const profile = mkdtempSync(join(tmpdir(), 'smack-tx-'));
const port = 9225;
const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--no-sandbox',
    `--user-data-dir=${profile}`,
    `--remote-debugging-port=${port}`,
    '--window-size=1600,1000',
    '--disable-gpu',
    '--enable-unsafe-swiftshader',
    '--hide-scrollbars',
    'about:blank',
  ],
  { stdio: 'ignore', windowsHide: true },
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

for (let i = 0; i < 80; i++) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/json/version`);
    if (r.ok) break;
  } catch {
    // not up yet
  }
  await sleep(250);
}
const target = await (
  await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })
).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => {
  ws.addEventListener('open', res);
  ws.addEventListener('error', rej);
});
let nextId = 1;
const pending = new Map();
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const id = nextId++;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
await send('Runtime.enable');
const evalJs = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) return { error: r.result.exceptionDetails.text, detail: r.result.exceptionDetails.exception?.description };
  return r.result?.result?.value;
};
for (let i = 0; i < 120; i++) {
  const ready = await evalJs(`!!window.__editor?.getState().project && !!window.__stage`);
  if (ready === true) break;
  await sleep(500);
}
await sleep(800);

const script = String.raw`(async () => {
  const ed = window.__editor;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const state = () => ed.getState();
  const stageEl = document.querySelector('.stage');
  if (!stageEl) return { error: 'no .stage' };
  const key = (k, opts = {}) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...opts }));
  const move = (x, y, opts = {}) => stageEl.dispatchEvent(new PointerEvent('pointermove', {
    clientX: x, clientY: y, bubbles: true, pointerId: 1, pointerType: 'mouse', ...opts,
  }));
  const select = async (boneIndex) => {
    const st = state();
    const track = st.rigTrack();
    if (!track) return null;
    st.setFrame(0);
    st.select([{ timelineId: track.timelineId, boneIndex, frame: 0 }]);
    await wait(60);
    return boneIndex;
  };
  const read = (boneIndex) => {
    const st = state();
    const track = st.rigTrack();
    const b = track?.bones.find((x) => x.boneIndex === boneIndex);
    const val = (ch) => b?.[ch]?.find((k) => k.frame === st.frame)?.value ?? null;
    return {
      frame: st.frame,
      x: val('x'), y: val('y'), z: val('z'),
      depthOffset: val('depthOffset'),
      quat: val('rotationQuat'),
      sx: val('scaleX'), sy: val('scaleY'), sz: val('scaleZ'),
      undo: state().undoStack.length,
    };
  };
  const begin = async (kind) => {
    const r = stageEl.getBoundingClientRect();
    const cx = r.left + r.width * 0.5;
    const cy = r.top + r.height * 0.5;
    key(kind);
    await wait(20);
    // Anchor 150 px away from the character centre, then move. Two moves: the first anchors.
    move(cx + 150, cy);
    await wait(20);
    return { cx, cy };
  };
  const afterUndo = () => { state().undo(); };
  const resetAll = async () => {
    while (state().undoStack.length) state().undo();
    await wait(50);
    await select(bone);
  };

  const report = {};

  // Pick a child bone that is keyed at frame 0 (Ari Idle has 12 bones).
  state().setAnimation(0);
  await wait(100);
  const bone = 1;
  await select(bone);

  // The viewport is Z-up. Turning the hip through 90 degrees must move the
  // rig into profile and activate its front/back surfaces even in 2D.
  if (state().project.animationRigs[0].bones[0]?.name === 'hip') {
    await select(0);
    const stage = window.__stage;
    const rect = stageEl.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    key('r'); key('z'); await wait(50);
    move(x, y); move(x - 90, y); key('Enter');
    await wait(150);
    const layers = [...stage.sprites.values()];
    const shell = layers.find(layer => layer.displaced && layer.back);
    const normal = shell?.mesh.position.clone().set(0, 0, 1).applyQuaternion(shell.mesh.quaternion);
    report.hipTurn = {
      mode: stage.mode,
      shells: layers.filter(layer => layer.displaced && layer.back).length,
      normalX: normal?.x,
      relief: shell?.mesh.material.uniforms.uRelief.value,
      history: state().undoStack.length,
    };
    await resetAll();
  }

  // G in the screen plane.
  let before = read(bone);
  key('g');
  await wait(20);
  let r = stageEl.getBoundingClientRect();
  let cx = r.left + r.width * 0.5, cy = r.top + r.height * 0.5;
  move(cx, cy + 120); move(cx + 80, cy + 40); key('Enter');
  await wait(60);
  let after = read(bone);
  report.grab = { before, after };
  afterUndo(); await wait(30); await select(bone);

  // G Z: true depth, not depthOffset.
  before = read(bone);
  key('g'); key('z'); await wait(20);
  move(cx, cy + 120); move(cx + 120, cy + 120); key('Enter');
  await wait(60);
  after = read(bone);
  report.grabZ = { before, after };
  afterUndo(); await wait(30); await select(bone);

  // Numeric G: typed 1 unit along the default X axis.
  before = read(bone);
  key('g'); key('1'); key('Enter');
  await wait(60);
  after = read(bone);
  report.numericG = { before, after };
  afterUndo(); await wait(30); await select(bone);

  // R around the pivot. The first move anchors the gesture, the second anchors the screen angle,
  // the third applies the rotation.
  before = read(bone);
  key('r'); await wait(20);
  move(cx + 150, cy); move(cx + 150, cy + 10); move(cx + 40, cy + 150); key('Enter');
  await wait(60);
  after = read(bone);
  report.rotate = { before, after };
  afterUndo(); await wait(30); await select(bone);

  // Alt+R reset.
  key('r'); await wait(20);
  move(cx + 150, cy); move(cx + 150, cy + 10); move(cx + 40, cy + 150); key('Enter');
  await wait(60);
  const rotated = read(bone);
  key('r', { altKey: true });
  await wait(60);
  const reset = read(bone);
  report.resetR = { rotated, reset };
  afterUndo(); await wait(30); await select(bone);

  // S radial.
  before = read(bone);
  key('s'); await wait(20);
  move(cx + 60, cy); move(cx + 160, cy); key('Enter');
  await wait(60);
  after = read(bone);
  report.scale = { before, after };

  await resetAll();

  // R Y Y: double-tap local axis, a twist around the bone length.
  before = read(bone);
  key('r'); await wait(10); key('y'); await wait(10); key('y'); await wait(10);
  move(cx + 150, cy); move(cx + 150, cy + 10); move(cx + 40, cy + 150); key('Enter');
  await wait(60);
  after = read(bone);
  report.rotateLocalY = { before, after };
  await resetAll();

  // R R: trackball.
  before = read(bone);
  key('r'); await wait(10); key('r'); await wait(10);
  move(cx + 150, cy); move(cx + 160, cy + 20); move(cx + 210, cy + 80); key('Enter');
  await wait(60);
  after = read(bone);
  report.trackball = { before, after };
  await resetAll();

  // Numeric rotation: type -45 and confirm.
  before = read(bone);
  key('r'); await wait(10); key('-'); key('4'); key('5'); key('Enter');
  await wait(60);
  after = read(bone);
  report.numericR = { before, after };
  await resetAll();

  // G with Shift+X excludes X: the local X channel must stay put.
  before = read(bone);
  key('g'); await wait(10); key('x', { shiftKey: true }); await wait(10);
  move(cx, cy + 120); move(cx + 80, cy + 40); key('Enter');
  await wait(60);
  after = read(bone);
  report.planeGX = { before, after };
  await resetAll();

  // S Z is not a live channel: it must leave both scales alone.
  before = read(bone);
  key('s'); await wait(10); key('z'); await wait(10);
  move(cx + 60, cy); move(cx + 160, cy); key('Enter');
  await wait(60);
  after = read(bone);
  report.scaleZ = { before, after };

  // 2.5D: a modal gesture owns the pointer, so the camera must not orbit under it.
  await resetAll();
  const btn25 = [...document.querySelectorAll('.stage-controls button')].find((b) => b.textContent?.trim() === '2.5d');
  btn25?.click();
  await wait(400);
  const yaw0 = window.__stage?.orbit.yaw;
  before = read(bone);
  key('g'); await wait(20);
  move(cx, cy + 120); move(cx + 80, cy + 40); key('Enter');
  await wait(80);
  after = read(bone);
  report.grab25 = { before, after, yaw0, yaw1: window.__stage?.orbit.yaw };
  const btn2d = [...document.querySelectorAll('.stage-controls button')].find((b) => b.textContent?.trim() === '2d');
  btn2d?.click();
  await wait(300);

  // The inspector must read the render-space delta: this bone is a pure ~10.27 degree local Z.
  await resetAll();
  report.inspector = {
    values: [...document.querySelectorAll('.inspector input[type=number]')].map((i) => i.value),
  };

  return report;
})()`;

const out = await evalJs(script);
console.log(JSON.stringify(out, null, 1));
ws.close();
chrome.kill();

if (out?.error || (out?.hipTurn && !(out.hipTurn.shells > 0 &&
    Math.abs(out.hipTurn.normalX) > 0.99 && out.hipTurn.relief > 0 && out.hipTurn.history === 1))) {
  throw new Error('Hip turn regression: ' + JSON.stringify(out.hipTurn ?? out));
}
