// Compare our 3D view against a shipped-editor capture at the same orbit angle.
//
// Captures the editor headlessly, crops each image to the character (warm-art bbox) and scales both to
// the same height, then writes a side-by-side sheet and prints the width/height of each silhouette.
// The shipped editor's 3D view keeps the layers as fixed cards, so its silhouette should simply
// foreshorten by cos(yaw); that ratio is the acceptance check.
//
// usage:
//   node tools/compare-3d-look.mjs <ref.png> <refYawDeg> <out.png> [<ref2> <yaw2> ...]
//   node tools/compare-3d-look.mjs --angles 0,40,64 <out.png>      (our captures only)
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';

const args = process.argv.slice(2);
const APP = process.env.SMACK_APP_URL ?? 'http://localhost:5274/';
const PITCH = Number(process.env.SMACK_PITCH ?? -8);
const TILE_W = 420;
const TILE_H = 560;

function warmBox(png) {
  const rx0 = Math.round(png.width * 0.18);
  const rx1 = Math.round(png.width * 0.75);
  const ry0 = Math.round(png.height * 0.12);
  const ry1 = Math.round(png.height * 0.92);
  let x0 = 1e9;
  let y0 = 1e9;
  let x1 = -1;
  let y1 = -1;
  let n = 0;
  for (let y = ry0; y < ry1; y++) {
    for (let x = rx0; x < rx1; x++) {
      const i = (y * png.width + x) * 4;
      const r = png.data[i];
      const g = png.data[i + 1];
      const b = png.data[i + 2];
      // Warm art (skin, hair, metal) against the cool grid room, minus the white grid lines.
      // Warm art (skin, hair, metal) against the cool room, excluding the white grid lines, the pale
      // bone blades and the saturated editor axis gizmo (its red arm reads as warm skin otherwise).
      const warm =
        r > 120 &&
        r - b > 30 &&
        r - g > 10 &&
        r - g < 120 &&
        !(r > 225 && g > 225 && b > 215);
      if (!warm) continue;
      n++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < x0) return { x0: 0, y0: 0, w: png.width, h: png.height };
  return { x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1, n };
}

function tile(png) {
  const box = warmBox(png);
  const margin = Math.round(Math.max(box.w, box.h) * 0.12);
  const cx = box.x0 - margin;
  const cy = box.y0 - margin;
  const cw = box.w + margin * 2;
  const ch = box.h + margin * 2;
  const scale = Math.min(TILE_W / cw, TILE_H / ch);
  const dst = new PNG({ width: TILE_W, height: TILE_H });
  const ox = Math.round((TILE_W - cw * scale) / 2);
  const oy = Math.round((TILE_H - ch * scale) / 2);
  dst.data.fill(18);
  for (let y = 0; y < TILE_H; y++) {
    for (let x = 0; x < TILE_W; x++) {
      if (x < ox || y < oy) continue;
      const sx = Math.round(cx + (x - ox) / scale);
      const sy = Math.round(cy + (y - oy) / scale);
      if (sx < 0 || sy < 0 || sx >= png.width || sy >= png.height) continue;
      const si = (sy * png.width + sx) * 4;
      const di = (y * TILE_W + x) * 4;
      dst.data[di] = png.data[si];
      dst.data[di + 1] = png.data[si + 1];
      dst.data[di + 2] = png.data[si + 2];
      dst.data[di + 3] = 255;
    }
  }
  return dst;
}

/** Capture the editor at a yaw, returning a decoded PNG. */
async function capture(yaw) {
  const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  const port = 9431 + Math.floor(Math.random() * 40);
  const profile = mkdtempSync(join(tmpdir(), 'smack-cmp-'));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const chrome = spawn(CHROME, [
    '--headless=new', '--no-sandbox', `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`,
    '--window-size=1400,850', '--disable-gpu', '--enable-unsafe-swiftshader', 'about:blank',
  ], { stdio: 'ignore' });
  try {
    for (let i = 0; i < 80; i++) {
      try { const r = await fetch(`http://127.0.0.1:${port}/json/version`); if (r.ok) break; } catch { /* not up */ }
      await sleep(250);
    }
    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(`${APP}?bones=1`)}`, { method: 'PUT' })).json();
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
    await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 850, deviceScaleFactor: 1, mobile: false });
    const evalJs = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      return r.result?.result?.value;
    };
    for (let i = 0; i < 80; i++) {
      if (await evalJs('!!window.__stage && window.__stage.sprites.size > 0')) break;
      await sleep(300);
    }
    await sleep(1400);
    const data = await evalJs(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const s = window.__stage;
      const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === '3d');
      if (b && s.mode !== '3d') { b.click(); await wait(500); }
      s.orbit.yaw = ${yaw} * Math.PI / 180;
      s.orbit.pitch = ${PITCH} * Math.PI / 180;
      // Distance is left to the editor's own 3D framing, which is what the shipped captures show.
      s.render();
      await wait(150);
      s.render();
      return s.renderer.domElement.toDataURL('image/png');
    })()`);
    ws.close();
    return PNG.sync.read(Buffer.from(data.split(',')[1], 'base64'));
  } finally {
    chrome.kill();
  }
}

const pairs = [];
let out = 'compare-3d-look.png';
if (args[0] === '--angles') {
  for (const yaw of String(args[1] ?? '0,40,64').split(',').map(Number)) {
    pairs.push({ ref: null, yaw, ours: await capture(yaw) });
  }
  out = args[2] ?? out;
} else {
  // An odd argument count means the last one is the output path.
  const hasOut = args.length % 2 === 1;
  const pairArgs = hasOut ? args.slice(0, -1) : args;
  if (hasOut) out = args[args.length - 1] ?? out;
  for (let i = 0; i < pairArgs.length; i += 2) {
    const ref = pairArgs[i];
    if (!ref) break;
    const yaw = Number(pairArgs[i + 1] ?? 0);
    pairs.push({ ref: PNG.sync.read(readFileSync(ref)), yaw, ours: await capture(yaw) });
  }
}

const cols = pairs.length * (pairs[0]?.ref ? 2 : 1);
const gap = 8;
const sheet = new PNG({ width: cols * TILE_W + (cols + 1) * gap, height: TILE_H + gap * 2 });
sheet.data.fill(30);
let col = 0;
for (const p of pairs) {
  const row = p.ref ? [p.ref, p.ours] : [p.ours];
  for (const img of row) {
    const t = tile(img);
    const ox = gap + col * (TILE_W + gap);
    for (let y = 0; y < TILE_H; y++) {
      for (let x = 0; x < TILE_W; x++) {
        const si = (y * TILE_W + x) * 4;
        const di = ((gap + y) * sheet.width + ox + x) * 4;
        sheet.data[di] = t.data[si];
        sheet.data[di + 1] = t.data[si + 1];
        sheet.data[di + 2] = t.data[si + 2];
        sheet.data[di + 3] = 255;
      }
    }
    col++;
  }
  const rb = p.ref ? warmBox(p.ref) : null;
  const ob = warmBox(p.ours);
  const refText = rb
    ? `shipped ${rb.w}x${rb.h} px ${rb.n} art px w/h ${(rb.w / rb.h).toFixed(3)}   `
    : '';
  console.log(
    `yaw ${String(p.yaw).padStart(2)}  ${refText}ours ${ob.w}x${ob.h} px ${ob.n} art px w/h ${(ob.w / ob.h).toFixed(3)}`,
  );
}
writeFileSync(out, PNG.sync.write(sheet));
console.log(`wrote ${out}`);
