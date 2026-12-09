// Localise the silhouette bleed: render our 3D view twice at an identical camera, once with the
// depth test on (current) and once with it forced off (painter order), diff the pixels that change, and
// name the layer that owns them by hiding one layer at a time.
//
// usage: node tools/diff-3d-layers.mjs [yaw] [pitch] [outPrefix]
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';

const yaw = Number(process.argv[2] ?? 0);
const pitch = Number(process.argv[3] ?? 0);
const prefix = process.argv[4] ?? 'zz-bleed';
const APP = process.env.SMACK_APP_URL ?? 'http://localhost:5274/';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const port = 9481;
const profile = mkdtempSync(join(tmpdir(), 'smack-diff-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`,
  '--window-size=1400,850', '--disable-gpu', '--enable-unsafe-swiftshader', 'about:blank',
], { stdio: 'ignore' });

/** 3 px per art px: ppu = 3 / (26/256); distance solved for the 30 degree lens at this height. */
const H = 850;
const FOV = 30;
const ppu = 3 / (26 / 256);
const dist = H / (2 * ppu * Math.tan((FOV * Math.PI) / 360));

try {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/json/version`); if (r.ok) break; } catch { /* not up */ }
    await sleep(250);
  }
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(APP)}`, { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let nextId = 1;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  });
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  const send = (method, params = {}) => new Promise((resolve) => {
    const id = nextId++; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params }));
  });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: H, deviceScaleFactor: 1, mobile: false });
  const evalJs = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    return r.result?.result?.value;
  };
  for (let i = 0; i < 80; i++) {
    if (await evalJs('!!window.__stage && window.__stage.sprites.size > 0')) break;
    await sleep(300);
  }
  await sleep(1400);

  const setup = `(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const s = window.__stage;
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === '3d');
    if (b && s.mode !== '3d') { b.click(); await wait(500); }
    s.orbit.yaw = ${yaw} * Math.PI / 180;
    s.orbit.pitch = ${pitch} * Math.PI / 180;
    // Land on exactly 3 device px per art px: the art is authored on a 256 px cell of 26 rig units.
    const targetPpu = 3 / (26 / 256);
    s.orbit.distance = s.buffer.h / (2 * targetPpu * Math.tan(15 * Math.PI / 180));
    const boxes = [...document.querySelectorAll('label.check')];
    const bones = boxes.find((l) => l.textContent.trim().startsWith('bones'));
    if (bones && bones.querySelector('input').checked) bones.querySelector('input').click();
    await wait(200);
    s.render();
    await wait(150);
    return JSON.stringify({ ppu: s.pxPerUnit, dist: s.orbit.distance, layers: [...s.sprites.keys()] });
  })()`;
  const meta = JSON.parse(await evalJs(setup));
  console.log(`camera: yaw ${yaw} pitch ${pitch} dist ${meta.dist.toFixed(2)} ppu ${meta.ppu.toFixed(2)} (3 px per art px aimed)`);

  const shot = async (name, expr) => {
    const data = await evalJs(`(async () => {
      const s = window.__stage;
      ${expr}
      s.render();
      return s.renderer.domElement.toDataURL('image/png');
    })()`);
    const png = PNG.sync.read(Buffer.from(data.split(',')[1], 'base64'));
    writeFileSync(`${prefix}-${name}.png`, PNG.sync.write(png));
    return png;
  };

  const setDepth = (on) => `for (const e of s.sprites.values()) for (const m of [e.mesh, e.back]) { if (!m) continue; const mat = m.material; if (mat) { mat.depthTest = ${on}; mat.depthWrite = ${on}; mat.needsUpdate = true; } }`;
  const on = await shot('depthon', setDepth(true));
  const off = await shot('depthoff', setDepth(false));

  const mask = (png) => {
    const m = new Uint8Array(png.width * png.height);
    for (let i = 0; i < m.length; i++) {
      const p = i * 4;
      // Any drawn pixel (the canvas is transparent outside the room/character? it is opaque BG).
      m[i] = png.data[p + 3] > 0 ? 1 : 0;
    }
    return m;
  };
  const a = mask(on);
  const b = mask(off);
  const changed = [];
  for (let y = 0; y < on.height; y++) {
    for (let x = 0; x < on.width; x++) {
      const i = y * on.width + x;
      const pa = i * 4;
      const d =
        Math.abs(on.data[pa] - off.data[pa]) +
        Math.abs(on.data[pa + 1] - off.data[pa + 1]) +
        Math.abs(on.data[pa + 2] - off.data[pa + 2]);
      if (d > 24) changed.push({ x, y });
    }
  }
  void a;
  void b;
  let minX = 1e9;
  let minY = 1e9;
  let maxX = -1;
  let maxY = -1;
  for (const p of changed) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  console.log(
    `depth test on vs off: ${changed.length} px differ${changed.length ? `, inside ${maxX - minX + 1}x${maxY - minY + 1} at ${minX},${minY}` : ''}`,
  );

  // Which layer owns those pixels: with the depth test on, show one layer at a time and see which
  // capture differs from the empty background at each changed pixel. Materials are toggled rather than
  // mesh.visible, because the render loop re-derives mesh visibility every frame.
  const only = (id) =>
    `for (const [k, e] of s.sprites) { const keep = k === '${id}'; for (const m of [e.mesh, e.back]) { if (m && m.material) m.material.visible = keep; } }`;
  const owners = new Map();
  if (changed.length) {
    const none = await shot('none', `for (const e of s.sprites.values()) for (const m of [e.mesh, e.back]) { if (m && m.material) m.material.visible = false; }`);
    for (const id of meta.layers) {
      const layerPng = await shot(`only-${id}`, `${setDepthOn()} ${only(id)}`);
      let owned = 0;
      for (const p of changed) {
        const i = (p.y * layerPng.width + p.x) * 4;
        const pi = (p.y * none.width + p.x) * 4;
        const d =
          Math.abs(layerPng.data[i] - none.data[pi]) +
          Math.abs(layerPng.data[i + 1] - none.data[pi + 1]) +
          Math.abs(layerPng.data[i + 2] - none.data[pi + 2]);
        if (d > 24) owned++;
      }
      if (owned) owners.set(id, owned);
    }
  }
  console.log(
    `bleed attributed: ${
      [...owners.entries()].sort((p, q) => q[1] - p[1]).map(([id, n]) => `${id}=${n}px`).join('  ') || 'none'
    }`,
  );
  ws.close();
} finally {
  chrome.kill();
}

/** Keep the depth test on for the ownership pass, so each layer is drawn exactly as the final frame. */
function setDepthOn() {
  return `for (const e of s.sprites.values()) for (const m of [e.mesh, e.back]) { if (!m) continue; const mat = m.material; if (mat) { mat.depthTest = true; mat.depthWrite = true; mat.needsUpdate = true; } }`;
}
