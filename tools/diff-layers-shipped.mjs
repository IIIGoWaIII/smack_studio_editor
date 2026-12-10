// Attribute the shipped-vs-ours 3D disagreement to individual sprite layers.
//
// tools/diff-shipped.mjs reports the disagreement per 8x8 block ("torso", "legs"), which names a body
// region but not the card that owns the pixels. This renders the same frame once per layer (all other
// layers' materials hidden, so the render loop cannot re-derive visibility) on the same camera and
// pixel scale the diff uses, then asks which layer's coverage each disagreed art cell belongs to:
//
//   ours only     our art where the shipped capture has background - the layer whose own coverage
//                 contains that cell is the one drawing the excess.
//   shipped only  shipped art where we have background - no layer covers it, so it is attributed to
//                 the layer whose card edge is nearest (coverage dilated by two art pixels).
//
// usage: node tools/diff-layers-shipped.mjs <shipped.png> <yaw> [ppu]
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { artBox } from './measure-art-box.mjs';

const shippedFile = process.argv[2];
const yaw = Number(process.argv[3] ?? 0);
const targetPpu = Number(process.argv[4] ?? process.env.SMACK_PPU ?? 7.2) * 256 / 26;
const APP = process.env.SMACK_APP_URL ?? 'http://localhost:5274/';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const port = 9482;
const profile = mkdtempSync(join(tmpdir(), 'smack-layers-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ART_H = 85;
/** Same predicate as tools/diff-shipped.mjs: bright art, above the room's mid tones. */
const isArt = (r, g, b) => r + g + b > 210;

let ours;
let layers = [];
const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`,
  '--window-size=1600,1200', '--disable-gpu', '--enable-unsafe-swiftshader', 'about:blank',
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
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1200, deviceScaleFactor: 1, mobile: false });
  const evalJs = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    return r.result?.result?.value;
  };
  for (let i = 0; i < 80; i++) {
    if (await evalJs('!!window.__stage && window.__stage.sprites.size > 0')) break;
    await sleep(300);
  }
  await sleep(1400);

  const out = await evalJs(`(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const s = window.__stage;
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === '3d');
    if (b && s.mode !== '3d') { b.click(); await wait(500); }
    s.orbit.yaw = ${yaw} * Math.PI / 180;
    s.orbit.pitch = 0;
    s.orbit.distance = s.buffer.h / (2 * ${targetPpu} * Math.tan(20 * Math.PI / 360));
    const boxes = [...document.querySelectorAll('label.check')];
    const bones = boxes.find((l) => l.textContent.trim().startsWith('bones'));
    if (bones && bones.querySelector('input').checked) bones.querySelector('input').click();
    await wait(250);
    s.render();
    if (s.pxPerUnit > 0) s.orbit.distance *= s.pxPerUnit / ${targetPpu};
    await wait(150);
    s.render();
    const names = new Map((s.draw?.sprites ?? []).map((sp) => [sp.layerId, sp.layerName]));
    const shot = () => { s.render(); return s.renderer.domElement.toDataURL('image/png'); };
    const full = shot();
    const perLayer = [];
    for (const id of [...s.sprites.keys()]) {
      for (const [k, e] of s.sprites) {
        const keep = k === id;
        for (const m of [e.mesh, e.back]) if (m && m.material) m.material.visible = keep;
      }
      perLayer.push({ id, name: names.get(id) ?? id, png: shot() });
    }
    for (const e of s.sprites.values()) for (const m of [e.mesh, e.back]) if (m && m.material) m.material.visible = true;
    s.render();
    return JSON.stringify({ ppu: s.pxPerUnit, full, perLayer });
  })()`);
  const parsed = JSON.parse(out);
  ours = PNG.sync.read(Buffer.from(parsed.full.split(',')[1], 'base64'));
  layers = parsed.perLayer.map((l) => ({
    id: l.id,
    name: l.name,
    png: PNG.sync.read(Buffer.from(l.png.split(',')[1], 'base64')),
  }));
  console.log(`camera: yaw ${yaw} ppu ${parsed.ppu.toFixed(2)} (${targetPpu.toFixed(2)} aimed), ${layers.length} layers`);
  ws.close();
} finally {
  chrome.kill();
}

const shipped = PNG.sync.read(readFileSync(shippedFile));

/** Resample a capture to one pixel per art pixel inside `box`, averaging every source pixel in the cell. */
function toArtPx(png, box, outH = ART_H) {
  const scale = box.h / outH;
  const w = Math.round(box.w / scale);
  const dst = new PNG({ width: w, height: outH });
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, n = 0;
      for (let py = Math.floor(box.y0 + y * scale); py < Math.min(png.height, Math.ceil(box.y0 + (y + 1) * scale)); py++) {
        for (let px = Math.floor(box.x0 + x * scale); px < Math.min(png.width, Math.ceil(box.x0 + (x + 1) * scale)); px++) {
          const i = (py * png.width + px) * 4;
          r += png.data[i]; g += png.data[i + 1]; b += png.data[i + 2]; n++;
        }
      }
      const di = (y * w + x) * 4;
      dst.data[di] = n ? Math.round(r / n) : 0;
      dst.data[di + 1] = n ? Math.round(g / n) : 0;
      dst.data[di + 2] = n ? Math.round(b / n) : 0;
      dst.data[di + 3] = 255;
    }
  }
  return dst;
}

/** Fraction of a cell's source pixels that draw art. Averaging instead would let a layer that covers
 *  half a cell read as background, which is the opposite of what attribution needs. */
function coverage(png, box, outH = ART_H) {
  const scale = box.h / outH;
  const w = Math.round(box.w / scale);
  const cov = new Float32Array(w * outH);
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < w; x++) {
      let hit = 0, n = 0;
      for (let py = Math.floor(box.y0 + y * scale); py < Math.min(png.height, Math.ceil(box.y0 + (y + 1) * scale)); py++) {
        for (let px = Math.floor(box.x0 + x * scale); px < Math.min(png.width, Math.ceil(box.x0 + (x + 1) * scale)); px++) {
          const i = (py * png.width + px) * 4;
          if (isArt(png.data[i], png.data[i + 1], png.data[i + 2])) hit++;
          n++;
        }
      }
      cov[y * w + x] = n ? hit / n : 0;
    }
  }
  return { cov, w };
}

const ourBox = artBox(ours);
const shipBox = artBox(shipped);
const ourArt = toArtPx(ours, ourBox);
const shipArt = toArtPx(shipped, shipBox);
const W = Math.min(ourArt.width, shipArt.width);
const H = ART_H;
const maskOf = (png) => {
  const m = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * png.width + Math.min(png.width - 1, x)) * 4;
      m[y * W + x] = isArt(png.data[i], png.data[i + 1], png.data[i + 2]) ? 1 : 0;
    }
  }
  return m;
};
const a = maskOf(ourArt);
const s = maskOf(shipArt);

// Same alignment as tools/diff-shipped.mjs: centre the two masks, then search +/-2 for best IoU.
const centroidDx = (() => {
  let ao = 0, an = 0, so = 0, sn = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < ourArt.width; x++) if (a[y * W + x]) { ao += x; an++; }
    for (let x = 0; x < shipArt.width; x++) if (s[y * W + x]) { so += x; sn++; }
  }
  return (an ? ao / an : 0) - (sn ? so / sn : 0);
})();
let best = { dx: Math.round(centroidDx), dy: 0, iou: 0 };
for (let dx = Math.round(centroidDx) - 2; dx <= Math.round(centroidDx) + 2; dx++) {
  for (let dy = -2; dy <= 2; dy++) {
    let both = 0, ours = 0, theirs = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const oi = (y + dy) * W + (x + dx);
        const inOurs = x + dx >= 0 && x + dx < ourArt.width && y + dy >= 0 && y + dy < H && a[oi];
        const inShip = s[y * W + x];
        if (inOurs && inShip) both++;
        else if (inOurs) ours++;
        else if (inShip) theirs++;
      }
    }
    const iou = both / Math.max(1, both + ours + theirs);
    if (iou > best.iou) best = { dx, dy, iou };
  }
}
const { dx: bestDx, dy: bestDy } = best;
console.log(`alignment dx ${bestDx} dy ${bestDy}  silhouette IoU ${(100 * best.iou).toFixed(1)}%`);

const oursOnly = new Uint8Array(W * H);
const shipOnly = new Uint8Array(W * H);
let nOursOnly = 0, nShipOnly = 0;
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const j = y * W + x;
    const inOurs = x + bestDx >= 0 && x + bestDx < ourArt.width && y + bestDy >= 0 && y + bestDy < H && a[(y + bestDy) * W + (x + bestDx)];
    if (inOurs && !s[j]) { oursOnly[j] = 1; nOursOnly++; }
    else if (!inOurs && s[j]) { shipOnly[j] = 1; nShipOnly++; }
  }
}
console.log(`disagreement: ours only ${nOursOnly}  shipped only ${nShipOnly} art px`);

/** Coverage shifted by the same best alignment, so a layer's cells index the comparison grid. */
const shift = (cov, w) => {
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const sx = x + bestDx, sy = y + bestDy;
      if (sx < 0 || sy < 0 || sx >= w || sy >= H) continue;
      out[y * W + x] = cov[sy * w + sx];
    }
  }
  return out;
};

const rows = [];
for (const layer of layers) {
  const { cov } = coverage(layer.png, ourBox);
  const c = shift(cov, ourArt.width);
  let own = 0, inOursOnly = 0;
  const near = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const j = y * W + x;
      if (c[j] < 0.5) continue;
      own++;
      if (oursOnly[j]) inOursOnly++;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          near[ny * W + nx] = 1;
        }
      }
    }
  }
  let nearShipOnly = 0;
  for (let j = 0; j < W * H; j++) if (near[j] && shipOnly[j]) nearShipOnly++;
  rows.push({ name: layer.name, own, inOursOnly, nearShipOnly });
}

const pad = (v, n) => String(v).padStart(n);
console.log('');
console.log('layer                 own px   in ours-only   ships-only within 2 px');
rows.sort((p, q) => q.inOursOnly - p.inOursOnly);
for (const r of rows) {
  if (!r.own) continue;
  console.log(`${r.name.padEnd(20)} ${pad(r.own, 7)} ${pad(r.inOursOnly, 13)} ${pad(r.nearShipOnly, 26)}`);
}

// Evidence panel: red = ours only (labelled with the layers that own it), blue = shipped only.
{
  const S = 6;
  const img = new PNG({ width: W * S, height: H * S });
  for (let y = 0; y < H * S; y++) {
    for (let x = 0; x < W * S; x++) {
      const ax = Math.floor(x / S), ay = Math.floor(y / S);
      const j = ay * W + ax;
      const ours = a[(ay + bestDy) * W + (ax + bestDx)] && ax + bestDx < ourArt.width && ay + bestDy < H;
      const i = (y * W * S + x) * 4;
      const [r, g, b] = oursOnly[j] ? [220, 60, 60] : shipOnly[j] ? [70, 130, 230] : ours ? [60, 60, 60] : [18, 22, 28];
      img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = 255;
    }
  }
  const out = process.env.SMACK_LAYERS_OUT ?? `docs/img/diff-layers-${yaw}.png`;
  writeFileSync(out, PNG.sync.write(img));
  console.log(`\nwrote ${out} (grey = both, red = ours only, blue = shipped only)`);
}
