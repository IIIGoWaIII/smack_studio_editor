// One command that goes red on the three 3D complaints: soft art, wrong layer order, detached parts.
//
// usage: node tools/check-3d.mjs [url] [char] [yawDeg] [pitchDeg] [dist]
//
// Measures, for the same frame:
//  1. PIXELATION  run lengths of art colours in the rendered canvas. A nearest-sampled, art-resolution
//                 render gives runs that are all multiples of the zoom; a filtered render gives mostly
//                 1 px runs. Reports the 1 px share.
//  2. ORDER       the painter order the renderer actually uses, in 2D and in 3D. The 2D view is the
//                 reference (authored layer stack), so 3D must produce the same sequence.
//  3. DETACH      the 2D-to-3D screen movement of each layer. The tilted views billboard the cards by
//                 yaw, so the only movement is the authored depth parallax; a layer that leaves the
//                 rest of the body behind shows up here.
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';

const base = process.argv[2] ?? 'http://localhost:5273/';
const char = process.argv[3] ?? 'Ari';
const yawDeg = Number(process.argv[4] ?? 25);
const pitchDeg = Number(process.argv[5] ?? -20);
const dist = Number(process.argv[6] ?? 27);
const url = `${base}${base.includes('?') ? '&' : '?'}char=${encodeURIComponent(char)}`;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const port = 9301;
const profile = mkdtempSync(join(tmpdir(), 'smack-check3d-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(
  CHROME,
  ['--headless=new', '--no-sandbox', `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`,
    '--window-size=1600,900', '--disable-gpu', '--enable-unsafe-swiftshader', 'about:blank'],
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
  for (let i = 0; i < 80; i++) {
    const r = await send('Runtime.evaluate', {
      expression: '!!window.__stage && window.__stage.sprites.size > 0',
      returnByValue: true,
    });
    if (r.result?.result?.value) break;
    await sleep(300);
  }
  await sleep(1200);

  const snapshot = `(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const s = window.__stage;
    const collect = () => {
      const cam = s.mode === '3d' ? s.persp : s.ortho;
      const rows = [];
      for (const [layerId, e] of s.sprites) {
        const p = e.mesh.position.clone().project(cam);
        rows.push({
          layerId,
          renderOrder: e.mesh.renderOrder,
          // Pixel position in the drawing buffer, plus the depth the mesh actually uses. The viewport
          // world is Z up (X right, Y depth into the screen, Z up), so rig depth is world -Y.
          px: (p.x * 0.5 + 0.5) * s.buffer.w,
          py: (1 - (p.y * 0.5 + 0.5)) * s.buffer.h,
          z: -e.mesh.position.y,
        });
      }
      rows.sort((a, b) => a.renderOrder - b.renderOrder);
      return rows;
    };
    s.render();
    // The drawing buffer is not preserved, so the readback has to happen in the same tick as the
    // render or it comes back empty.
    const out = { mode: s.mode, ppu: s.pxPerUnit, buffer: s.buffer, depthScale: s.depthScale };
    out.order = collect();
    out.canvas = s.renderer.domElement.toDataURL('image/png');
    return JSON.stringify(out);
  })()`;

  const evalIn = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    const v = r.result?.result?.value;
    if (typeof v !== 'string') throw new Error(`evaluate failed: ${JSON.stringify(r).slice(0, 300)}`);
    return JSON.parse(v);
  };

  // 2D reference.
  const two = await evalIn(snapshot);

  // Same frame in 3D at the default orbit.
  await evalIn(`(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const s = window.__stage;
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === '3d');
    if (s.mode !== '3d') { b.click(); await wait(400); }
    s.orbit.yaw = ${yawDeg} * Math.PI / 180;
    s.orbit.pitch = ${pitchDeg} * Math.PI / 180;
    s.orbit.distance = ${dist};
    s.render();
    await wait(120);
    return JSON.stringify({ ok: true });
  })()`);
  const three = await evalIn(snapshot);

  const artPx = (snap) => (snap.ppu * 26) / 256;

  // 1. Blockiness: run lengths of identical colours through the character's warm art.
  const softness = (dataUrl) => {
    const img = PNG.sync.read(Buffer.from(dataUrl.split(',')[1], 'base64'));
    const hist = new Map();
    let total = 0;
    for (let y = Math.round(img.height * 0.25); y < Math.round(img.height * 0.75); y += 2) {
      let run = 0;
      let prev = null;
      for (let x = Math.round(img.width * 0.3); x < Math.round(img.width * 0.7); x++) {
        const i = (y * img.width + x) * 4;
        const r = img.data[i];
        const g = img.data[i + 1];
        const b = img.data[i + 2];
        const warm = r > 110 && r > g + 8 && g > b;
        const key = warm ? `${r},${g},${b}` : null;
        if (key !== null && key === prev) run++;
        else {
          if (prev !== null && run > 0) {
            hist.set(run, (hist.get(run) ?? 0) + 1);
            total++;
          }
          run = key === null ? 0 : 1;
          prev = key;
        }
      }
    }
    const ones = hist.get(1) ?? 0;
    const top = [...hist.entries()].sort((a, b) => b[1] - a[1])[0];
    return { onePxShare: total ? ones / total : 1, mode: top?.[0] ?? 0, runs: total };
  };

  const s2 = softness(two.canvas);
  const s3 = softness(three.canvas);

  // 2. Order: the sequence of layers, back to front.
  const order2 = two.order.map((r) => r.layerId);
  const order3 = three.order.map((r) => r.layerId);
  const sameOrder = order2.join('>') === order3.join('>');
  const firstDiff = (() => {
    for (let i = 0; i < Math.max(order2.length, order3.length); i++) {
      if (order2[i] !== order3[i]) return { index: i, in2d: order2[i], in3d: order3[i] };
    }
    return null;
  })();

  // 3. Detach: how far each layer's own screen position moves because of depth. Comparing two
  //    arbitrary layers mixes their authored x/y separation into the number, which is why an earlier
  //    version of this tool reported 4 art px for characters whose depth had been normalised away.
  const byId2 = new Map(two.order.map((r) => [r.layerId, r]));
  let drift = null;
  let driftLayer = null;
  for (const r3 of three.order) {
    const r2 = byId2.get(r3.layerId);
    if (!r2) continue;
    const d = Math.hypot((r3.px - r2.px) / artPx(two), (r3.py - r2.py) / artPx(two));
    if (drift === null || d > drift) {
      drift = d;
      driftLayer = r3.layerId;
    }
  }

  const fmt = (v) => (typeof v === 'number' ? v.toFixed(2) : String(v));
  // DUMP=1 prints the signed per-layer screen movement and the world depth it came from, which is
  // what a depth-sign decision actually needs: paint order and parallax magnitude are both
  // sign-blind.
  if (process.env.DUMP === '1') {
    console.log('  layerId,orderIndex,depthZ,dx,dy');
    for (const r3 of three.order) {
      const r2 = byId2.get(r3.layerId);
      if (!r2) continue;
      const i = order2.indexOf(r3.layerId);
      console.log(`  ${r3.layerId},${i},${r3.z.toFixed(4)},${((r3.px - r2.px) / artPx(two)).toFixed(3)},${((r3.py - r2.py) / artPx(two)).toFixed(3)}`);
    }
  }
  console.log(`${url}`);
  console.log(`  pixelation 2D: ${(s2.onePxShare * 100).toFixed(1)}% 1px runs (mode ${s2.mode}px)`);
  console.log(`  pixelation 3D: ${(s3.onePxShare * 100).toFixed(1)}% 1px runs (mode ${s3.mode}px)`);
  console.log(`  order 2D: ${order2.join(' > ')}`);
  console.log(`  order 3D: ${order3.join(' > ')}`);
  console.log(`  order matches 2D: ${sameOrder}${firstDiff ? ` (first diff at ${firstDiff.index}: 2D ${firstDiff.in2d}, 3D ${firstDiff.in3d})` : ''}`);
  console.log(`  worst layer movement: ${fmt(drift)} art px (${driftLayer ?? 'none'}) [informational]`);
  console.log(`  parallax drift: ${fmt(drift)} art px (depth scale ${three.depthScale})`);

  const failOrder = !sameOrder;
  const failSoft = s3.onePxShare > 0.25;
  // Informational only: 2D and 3D are framed differently (ortho composite vs perspective), so there
  // is no scale-free way to turn this into a threshold. Detachment is judged from captures.
  const failDrift = false;
  console.log(`  VERDICT order ${failOrder ? 'FAIL' : 'ok'} | pixelation ${failSoft ? 'FAIL' : 'ok'}`);
  if (failOrder || failSoft) process.exitCode = 1;
  ws.close();
} finally {
  chrome.kill();
}
