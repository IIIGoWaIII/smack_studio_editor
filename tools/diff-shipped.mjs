// Diff a shipped-editor capture against our 3D render at one pixel per art pixel.
//
// The shipped captures are at an arbitrary zoom, so the scale is fitted from the art box height (both
// are the same character, frame and pose), then both are resampled to one pixel per art pixel and
// compared: silhouette IoU, which pixels only one of the two has, outline weight in the ring around
// the silhouette, and the pale-blue bone blade coverage.
//
// usage: node tools/diff-shipped.mjs <shipped.png> <out.png> [yaw]
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { artBox } from './measure-art-box.mjs';

const shippedFile = process.argv[2];
const out = process.argv[3] ?? 'docs/img/diff-shipped.png';
const yaw = Number(process.argv[4] ?? 0);
const APP = process.env.SMACK_APP_URL ?? 'http://localhost:5274/';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const port = 9501;
const profile = mkdtempSync(join(tmpdir(), 'smack-dsh-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ours;
let oursBlades;
let ourPpu = 0;

const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`,
  '--window-size=1600,1200', '--disable-gpu', '--enable-unsafe-swiftshader', 'about:blank',
], { stdio: 'ignore' });

/** Opaque-ish art: anything clearly brighter than the dark outline. */
const isArt = (r, g, b) => r + g + b > 210;
/** The editor's pale-blue bone blade, and nothing else in either capture. */
const isBlade = (r, g, b) => b > r + 8 && b > 170 && g > 170 && r > 120;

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
  const shoot = async (bonesOn) => evalJs(`(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const s = window.__stage;
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === '3d');
    if (b && s.mode !== '3d') { b.click(); await wait(500); }
    s.orbit.yaw = ${yaw} * Math.PI / 180;
    s.orbit.pitch = 0;
    // Match the shipped capture's pixel scale (about 7.44 device px per art px at the 30 degree lens),
    // solved from this viewport so the whole character fits.
    // Exactly 7 device px per art px, so the quant pass renders one target texel per art pixel
    // (scale is an integer) and both captures are resampled to 1 px/art px from the same grid.
    const targetPpu = 7 * 256 / 26;
    s.orbit.distance = s.buffer.h / (2 * targetPpu * Math.tan(15 * Math.PI / 180));
    const boxes = [...document.querySelectorAll('label.check')];
    const bones = boxes.find((l) => l.textContent.trim().startsWith('bones'));
    if (bones) {
      const want = ${bonesOn};
      if (bones.querySelector('input').checked !== want) bones.querySelector('input').click();
    }
    await wait(250);
    s.render();
    await wait(150);
    s.render();
    return JSON.stringify({ png: s.renderer.domElement.toDataURL('image/png'), ppu: s.pxPerUnit });
  })()`);

  const artShot = JSON.parse(await shoot(false));
  ours = PNG.sync.read(Buffer.from(artShot.png.split(',')[1], 'base64'));
  ourPpu = artShot.ppu;
  const bladeShot = JSON.parse(await shoot(true));
  oursBlades = PNG.sync.read(Buffer.from(bladeShot.png.split(',')[1], 'base64'));
  ws.close();
} finally {
  chrome.kill();
}

const shipped = PNG.sync.read(readFileSync(shippedFile));

/** Crop to the art box and resample to `h` rows (one row per art pixel). */
function toArtPx(png, outH, tag) {
  const box = artBox(png);
  const scale = box.h / outH;
  const w = Math.round(box.w / scale);
  const dst = new PNG({ width: w, height: outH });
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < w; x++) {
      const sx = Math.min(png.width - 1, Math.round(box.x0 + (x + 0.5) * scale));
      const sy = Math.min(png.height - 1, Math.round(box.y0 + (y + 0.5) * scale));
      const si = (sy * png.width + sx) * 4;
      const di = (y * w + x) * 4;
      dst.data[di] = png.data[si];
      dst.data[di + 1] = png.data[si + 1];
      dst.data[di + 2] = png.data[si + 2];
      dst.data[di + 3] = 255;
    }
  }
  console.log(`${tag}: box ${box.w}x${box.h} at ${box.x0},${box.y0} -> ${w}x${outH} art px (${scale.toFixed(2)} px per art px)`);
  return dst;
}

// Our art is 85 art px tall at 1 art px per pixel; the shipped capture is scaled to the same height.
const ART_H = 85;
const oursArt = toArtPx(ours, ART_H, `ours (ppu ${ourPpu.toFixed(2)})`);
const shipArt = toArtPx(shipped, ART_H, 'shipped');

const W = Math.min(oursArt.width, shipArt.width);
const H = ART_H;
const masks = (png) => {
  const art = new Uint8Array(W * H);
  const blade = new Uint8Array(W * H);
  const lum = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * png.width + Math.min(png.width - 1, x)) * 4;
      const r = png.data[i];
      const g = png.data[i + 1];
      const b = png.data[i + 2];
      const j = y * W + x;
      art[j] = isArt(r, g, b) ? 1 : 0;
      blade[j] = isBlade(r, g, b) ? 1 : 0;
      lum[j] = 0.299 * r + 0.587 * g + 0.114 * b;
    }
  }
  return { art, blade, lum };
};
const a = masks(oursArt);
const s = masks(shipArt);

/** Blade mask for a capture, over the same art box the art comparison uses. */
function masksFor(png) {
  const box = artBox(png);
  const out = new Uint8Array(oursArt.width * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < oursArt.width; x++) {
      const px = Math.min(png.width - 1, Math.round(box.x0 + (x + 0.5) * (box.w / oursArt.width)));
      const py = Math.min(png.height - 1, Math.round(box.y0 + (y + 0.5) * (box.h / H)));
      const i = (py * png.width + px) * 4;
      out[y * oursArt.width + x] = isBlade(png.data[i], png.data[i + 1], png.data[i + 2]) ? 1 : 0;
    }
  }
  return out;
}

// Align the two masks on their centres, then search a small window for the best silhouette IoU, so a
// one-pixel crop difference cannot masquerade as a shape difference.
function score(dx, dy) {
  let both = 0;
  let onlyOurs = 0;
  let onlyShip = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const inOurs = x + dx >= 0 && x + dx < oursArt.width && a.art[y * W + x + dx];
      const inShip = x + dy * 0 + (x - dx) >= 0 ? s.art[y * W + x] : 0;
      if (inOurs && inShip) both++;
      else if (inOurs) onlyOurs++;
      else if (inShip) onlyShip++;
    }
  }
  return { both, onlyOurs, onlyShip, iou: both / Math.max(1, both + onlyOurs + onlyShip) };
}

const offsetX = Math.round(
  (() => {
    let ao = 0;
    let an = 0;
    let so = 0;
    let sn = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < oursArt.width; x++) {
        if (a.art[y * oursArt.width + x]) {
          ao += x;
          an++;
        }
      }
      for (let x = 0; x < shipArt.width; x++) {
        if (s.art[y * shipArt.width + x]) {
          so += x;
          sn++;
        }
      }
    }
    return (an ? ao / an : 0) - (sn ? so / sn : 0);
  })(),
);

let best = { dx: offsetX, dy: 0, both: 0, onlyOurs: 0, onlyShip: 0, iou: 0 };
for (let dx = offsetX - 2; dx <= offsetX + 2; dx++) {
  for (let dy = -2; dy <= 2; dy++) {
    let both = 0;
    let onlyOurs = 0;
    let onlyShip = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const oi = (y + dy) * W + (x + dx);
        const inOurs = x + dx >= 0 && x + dx < oursArt.width && y + dy >= 0 && y + dy < H && a.art[oi];
        const inShip = s.art[y * W + x];
        if (inOurs && inShip) both++;
        else if (inOurs) onlyOurs++;
        else if (inShip) onlyShip++;
      }
    }
    const iou = both / Math.max(1, both + onlyOurs + onlyShip);
    if (iou > best.iou) best = { dx, dy, both, onlyOurs, onlyShip, iou };
  }
}
void score;
const { dx: bestDx, dy: bestDy, both, onlyOurs, onlyShip, iou } = best;
console.log(`best alignment dx ${bestDx} dy ${bestDy}`);
console.log(`silhouette IoU ${(100 * iou).toFixed(1)}%  both ${both}  ours only ${onlyOurs}  shipped only ${onlyShip}`);
let bladeOurs = 0;
let bladeShip = 0;
let lumDiff = 0;
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const j = y * W + x;
    bladeShip += s.blade[j];
    lumDiff += Math.abs(a.lum[j] - s.lum[j]);
  }
}
// Blade coverage comes from a second capture with the bone gizmo on: the art-only capture hides it.
{
  const bm = masksFor(oursBlades);
  for (let j = 0; j < bm.length; j++) bladeOurs += bm[j];
}
console.log(`blade coverage: ours ${bladeOurs} art px  shipped ${bladeShip} art px`);
console.log(`mean |luminance| difference ${(lumDiff / (W * H)).toFixed(1)} of 255`);

/**
 * Figure = bright art plus the dark pixels hugging it, i.e. the drawn silhouette including its outline.
 * Comparing the figure's size with the bright box on both sides tells outline placement apart from a
 * genuinely smaller drawing: an outline drawn outside widens the figure past the bright mask, one drawn
 * inside leaves the figure the size of the art and shrinks the bright mask instead.
 */
function figureBox(m) {
  const dark = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) dark[y * W + x] = m.lum[y * W + x] < 90 ? 1 : 0;
  }
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -1;
  let y1 = -1;
  let pixels = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!m.art[y * W + x]) continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const j = ny * W + nx;
          if (!m.art[j] && !dark[j]) continue;
          if (m.art[j]) continue;
          pixels++;
          x0 = Math.min(x0, nx);
          x1 = Math.max(x1, nx);
          y0 = Math.min(y0, ny);
          y1 = Math.max(y1, ny);
        }
      }
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  }
  return { w: x1 - x0 + 1, h: y1 - y0 + 1, ring: pixels };
}
const figOurs = figureBox(a);
const figShip = figureBox(s);
const brightBox = (m) => {
  let x0 = Infinity;
  let x1 = -1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!m.art[y * W + x]) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
    }
  }
  return x1 - x0 + 1;
};
console.log(
  `bright width: ours ${brightBox(a)}  shipped ${brightBox(s)} art px   figure width: ours ${figOurs.w}  shipped ${figShip.w}   dark ring px: ours ${figOurs.ring}  shipped ${figShip.ring}`,
);

// Overlap map: green = both, red = ours only, blue = shipped only, dark = neither.
const zoom = 5;
const pad = 8;
const sheet = new PNG({ width: W * zoom * 3 + pad * 4, height: H * zoom + pad * 2 });
sheet.data.fill(24);
const blit = (png, ox) => {
  for (let y = 0; y < png.height * zoom; y++) {
    for (let x = 0; x < png.width * zoom; x++) {
      const si = (Math.floor(y / zoom) * png.width + Math.floor(x / zoom)) * 4;
      const di = ((pad + y) * sheet.width + ox + x) * 4;
      sheet.data[di] = png.data[si];
      sheet.data[di + 1] = png.data[si + 1];
      sheet.data[di + 2] = png.data[si + 2];
      sheet.data[di + 3] = 255;
    }
  }
};
blit(shipArt, pad);
blit(oursArt, pad * 2 + W * zoom);
const overlap = new PNG({ width: W, height: H });
for (let j = 0; j < W * H; j++) {
  const di = j * 4;
  const [r, g, b] = a.art[j] && s.art[j] ? [40, 190, 90] : a.art[j] ? [220, 60, 60] : s.art[j] ? [60, 110, 230] : [24, 24, 24];
  overlap.data[di] = r;
  overlap.data[di + 1] = g;
  overlap.data[di + 2] = b;
  overlap.data[di + 3] = 255;
}
blit(overlap, pad * 3 + W * zoom * 2);
writeFileSync(out, PNG.sync.write(sheet));
console.log(`wrote ${out} (shipped | ours | green=both red=ours only blue=shipped only)`);
