// Pixel-diff our 3D view against our own 2D composite at the same scale (3 device px per art px), to
// name the exact difference instead of comparing bounding boxes.
//
// usage: node tools/diff-3d-2d.mjs [out.png]
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { artBox } from './measure-art-box.mjs';

const out = process.argv[2] ?? 'docs/img/diff-3d-2d.png';
const APP = process.env.SMACK_APP_URL ?? 'http://localhost:5274/';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const port = 9491;
const profile = mkdtempSync(join(tmpdir(), 'smack-d3d-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`,
  '--window-size=1400,900', '--disable-gpu', '--enable-unsafe-swiftshader', 'about:blank',
], { stdio: 'ignore' });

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
  await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
  const evalJs = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    return r.result?.result?.value;
  };
  for (let i = 0; i < 80; i++) {
    if (await evalJs('!!window.__stage && window.__stage.sprites.size > 0')) break;
    await sleep(300);
  }
  await sleep(1400);

  // 3 px per art px, face-on, bones off so only the art is compared.
  const shoot = async (mode) => {
    const data = await evalJs(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const s = window.__stage;
      const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(mode)});
      if (b && s.mode !== ${JSON.stringify(mode)}) { b.click(); await wait(500); }
      if (s.mode === '2d') {
        s.canvas2d.scale = 3;
      } else {
        const targetPpu = 3 / (26 / 256);
        s.orbit.yaw = 0;
        s.orbit.pitch = 0;
        s.orbit.distance = s.buffer.h / (2 * targetPpu * Math.tan(15 * Math.PI / 180));
      }
      s.render();
      await wait(150);
      s.render();
      return JSON.stringify({ png: s.renderer.domElement.toDataURL('image/png'), ppu: s.pxPerUnit, scale: s.canvas2d.scale, buffer: s.buffer });
    })()`);
    const parsed = JSON.parse(data);
    return { ...parsed, img: PNG.sync.read(Buffer.from(parsed.png.split(',')[1], 'base64')) };
  };

  const two = await shoot('2d');
  const three = await shoot('3d');
  console.log(`2D: scale ${two.scale} px/artpx  buffer ${two.buffer.w}x${two.buffer.h}`);
  console.log(`3D: ppu ${three.ppu.toFixed(2)} -> ${(three.ppu * 26 / 256).toFixed(2)} px/artpx  buffer ${three.buffer.w}x${three.buffer.h}`);

  // Resample both to one pixel per art px, aligned on the art box centre.
  const toArtPx = (img, pxPerArt) => {
    const box = artBox(img);
    const w = Math.round(box.w / pxPerArt);
    const h = Math.round(box.h / pxPerArt);
    const dst = new PNG({ width: w, height: h });
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const sx = Math.min(img.width - 1, Math.round(box.x0 + (x + 0.5) * pxPerArt));
        const sy = Math.min(img.height - 1, Math.round(box.y0 + (y + 0.5) * pxPerArt));
        const si = (sy * img.width + sx) * 4;
        const di = (y * w + x) * 4;
        dst.data[di] = img.data[si];
        dst.data[di + 1] = img.data[si + 1];
        dst.data[di + 2] = img.data[si + 2];
        dst.data[di + 3] = 255;
      }
    }
    return dst;
  };

  const a = toArtPx(two.img, 3);
  const b = toArtPx(three.img, (three.ppu * 26) / 256);
  console.log(`art box 2D ${a.width}x${a.height}  3D ${b.width}x${b.height}`);

  // Side-by-side at 6x plus an amplified difference panel aligned on the top-left of each box.
  const zoom = 5;
  const pad = 6;
  const W = a.width * zoom + b.width * zoom + Math.max(a.width, b.width) * zoom + pad * 4;
  const H = Math.max(a.height, b.height) * zoom + pad * 2;
  const sheet = new PNG({ width: W, height: H });
  sheet.data.fill(24);
  const blit = (img, ox) => {
    for (let y = 0; y < img.height * zoom; y++) {
      for (let x = 0; x < img.width * zoom; x++) {
        const si = (Math.floor(y / zoom) * img.width + Math.floor(x / zoom)) * 4;
        const di = ((pad + y) * W + ox + x) * 4;
        sheet.data[di] = img.data[si];
        sheet.data[di + 1] = img.data[si + 1];
        sheet.data[di + 2] = img.data[si + 2];
        sheet.data[di + 3] = 255;
      }
    }
  };
  blit(a, pad);
  blit(b, pad * 2 + a.width * zoom);
  const diff = new PNG({ width: Math.max(a.width, b.width), height: Math.max(a.height, b.height) });
  let differing = 0;
  for (let y = 0; y < diff.height; y++) {
    for (let x = 0; x < diff.width; x++) {
      const ai = (Math.min(a.height - 1, y) * a.width + Math.min(a.width - 1, x)) * 4;
      const bi = (Math.min(b.height - 1, y) * b.width + Math.min(b.width - 1, x)) * 4;
      const d =
        Math.abs(a.data[ai] - b.data[bi]) +
        Math.abs(a.data[ai + 1] - b.data[bi + 1]) +
        Math.abs(a.data[ai + 2] - b.data[bi + 2]);
      if (d > 60) differing++;
      const di = (y * diff.width + x) * 4;
      const v = Math.min(255, d * 2);
      diff.data[di] = v;
      diff.data[di + 1] = v;
      diff.data[di + 2] = v;
      diff.data[di + 3] = 255;
    }
  }
  blit(diff, pad * 3 + (a.width + b.width) * zoom);
  writeFileSync(out, PNG.sync.write(sheet));
  const total = a.width * a.height;
  console.log(`art pixels differing (aligned top-left): ${differing} of ${total} (${((100 * differing) / total).toFixed(1)}%)`);
  console.log(`wrote ${out} (2D | 3D | amplified diff)`);
  ws.close();
} finally {
  chrome.kill();
}
