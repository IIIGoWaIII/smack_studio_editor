// Does the tilted-view depth scale hold still while scrubbing?
//
// `rebuildSprites` normalises the layer stack to DEPTH_SPREAD_TARGET. When the reference was the
// current frame's spread, the scale changed on every frame: Ari `Down strong` authors 0.98..4.63 rig
// units, so the same character was rescaled by up to 4.7x mid-animation (the accordion). The
// reference is now the animation's widest frame, so `state.depthAutoScale` must be one constant for
// every frame of an animation.
//
// usage: node tools/check-depth-scale.mjs [url] [char] [anim]
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = process.argv[2] ?? 'http://localhost:5273/';
const char = process.argv[3] ?? 'Ari';
const anim = process.argv[4] ?? 'Down strong';
const url = `${base}${base.includes('?') ? '&' : '?'}char=${encodeURIComponent(char)}&anim=${encodeURIComponent(anim)}`;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const port = 9302;
const profile = mkdtempSync(join(tmpdir(), 'smack-depthscale-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(
  CHROME,
  ['--headless=new', '--no-sandbox', `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`,
    '--window-size=1200,800', '--disable-gpu', '--enable-unsafe-swiftshader', 'about:blank'],
  { stdio: 'ignore' },
);

try {
  let version = null;
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (r.ok) {
        version = await r.json();
        break;
      }
    } catch {
      // not up yet
    }
    await sleep(250);
  }
  if (!version) throw new Error('chrome devtools never came up');

  const target = await (
    await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })
  ).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let nextId = 1;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  });
  await new Promise((res, rej) => {
    ws.addEventListener('open', res);
    ws.addEventListener('error', rej);
  });
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const id = nextId++;
      pending.set(id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });

  await send('Page.enable');
  await send('Runtime.enable');
  for (let i = 0; i < 100; i++) {
    const r = await send('Runtime.evaluate', {
      expression: '!!window.__stage && window.__stage.sprites.size > 0 && !!window.__editor',
      returnByValue: true,
    });
    if (r.result?.result?.value) break;
    await sleep(300);
  }
  await sleep(800);

  const evalJson = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    const v = r.result?.result?.value;
    if (typeof v !== 'string') throw new Error(`evaluate failed: ${JSON.stringify(r).slice(0, 300)}`);
    return JSON.parse(v);
  };

  // Switch to 3D so the depth scale is actually applied.
  await evalJson(`(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const s = window.__stage;
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === '3d');
    if (s.mode !== '3d') { b.click(); await wait(500); }
    return JSON.stringify({ ok: true });
  })()`);

  const read = async (frame) => {
    const r = await send('Runtime.evaluate', {
      expression: `(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        window.__editor.getState().setFrame(${frame});
        await wait(250);
        const s = window.__stage;
        const rows = [...s.sprites.values()].map((e) => ({ id: e.mesh.userData.layerId, y: e.mesh.position.y, f: e.spatialDepth }));
        return JSON.stringify({ scale: s.depthAutoScale, frame: ${frame}, rows });
      })()`,
      returnByValue: true,
      awaitPromise: true,
    });
    const v = r.result?.result?.value;
    if (typeof v !== 'string') throw new Error(`evaluate failed: ${JSON.stringify(r).slice(0, 300)}`);
    return JSON.parse(v);
  };

  const numFrames = await evalJson(
    `JSON.stringify({ n: window.__editor.getState().doc?.numFrames ?? 1 })`,
  ).then((o) => o.n);

  const scales = [];
  for (let f = 0; f < numFrames; f++) {
    const row = await read(f);
    scales.push(row.scale);
    if (f < 12) {
      const head = row.rows.find((r) => r.id === 'Layer4');
      console.log(
        `  frame ${String(f).padStart(3)}  autoScale ${row.scale.toFixed(5)}  headLayerY ${head ? head.y.toFixed(4) : '-'}`,
      );
    }
  }
  const min = Math.min(...scales);
  const max = Math.max(...scales);
  const spread = max - min;
  console.log(`\n${char} / ${anim}: ${numFrames} frames, depthAutoScale ${min.toFixed(5)}..${max.toFixed(5)}`);
  console.log(`  drift ${spread.toExponential(2)} (a per-frame normaliser drifts by design)`);
  console.log(`  VERDICT ${spread < 1e-9 ? 'constant ok' : 'FAIL: scale changes while scrubbing'}`);
  if (spread >= 1e-9) process.exitCode = 1;
  ws.close();
} finally {
  chrome.kill();
}
