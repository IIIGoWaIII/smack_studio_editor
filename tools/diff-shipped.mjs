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
const BASE = process.env.SMACK_APP_URL ?? 'http://localhost:5274/';
// SMACK_FOV puts our camera on a different lens at the *same* pixel scale, so perspective compression
// is scored on its own instead of being mixed into framing or zoom. Unset means the app's default
// lens, which is what the pinned numbers above were measured with.
const FOV = process.env.SMACK_FOV ? Number(process.env.SMACK_FOV) : null;
const APP = FOV === null
  ? BASE
  : BASE + (BASE.includes('?') ? '&' : '?') + 'fov=' + FOV;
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

/** Opaque-ish art: brightness above the room's mid tones. Run with the room at the same hue on both
 *  sides (`?hue=92`) so the comparison is like for like. */
const isArt = (r, g, b) => r + g + b > 210;
/** The editor's bone blade: a warm off-white, rgb(212,211,194) in the shipped capture. Measured there
 *  rather than assumed, and the test is warm-and-pale so the cyan room glow and the pale blue this used
 *  to be cannot be counted. */
const isBlade = (r, g, b) => r + g + b > 560 && r >= g && g >= b && r - b < 45 && r > 150;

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
    // A ppu sweep (7.0 / 7.2 / 7.44 / 7.7) puts the phase uncertainty at about +/-2 IoU points per
    // angle: yaw 0 spans 82.7-86.7, 40 spans 77.3-80.8, 64 spans 65.0-68.2. 7.2 has the best mean
    // overlap of the four, so it is the default; SMACK_PPU overrides it. SMACK_FOV puts the capture
    // on another lens at the same pixel scale (see the lens table in docs/features/02-depth-3d-pipeline).
    const targetPpu = ${Number(process.env.SMACK_PPU ?? 7.2) * 256 / 26};
    // Start from the app's own default lens, then correct the distance from the ppu the app actually
    // reported, so the capture sits at targetPpu whatever lens ?fov= put us on.
    s.orbit.distance = s.buffer.h / (2 * targetPpu * Math.tan(20 * Math.PI / 360));
    const boxes = [...document.querySelectorAll('label.check')];
    const bones = boxes.find((l) => l.textContent.trim().startsWith('bones'));
    if (bones) {
      const want = ${bonesOn};
      if (bones.querySelector('input').checked !== want) bones.querySelector('input').click();
    }
    await wait(250);
    s.render();
    if (s.pxPerUnit > 0) s.orbit.distance *= s.pxPerUnit / targetPpu;
    await wait(150);
    s.render();
    return JSON.stringify({ png: s.renderer.domElement.toDataURL('image/png'), ppu: s.pxPerUnit });
  })()`);

  // A capture of a shipped viewport carries the bone overlay, so ours is drawn too: it is then masked
  // out on both sides instead of being scored as an art difference. SMACK_BONES=0 renders ours without
  // it, for a capture that has no overlay.
  const artShot = JSON.parse(await shoot(process.env.SMACK_BONES !== '0'));
  ours = PNG.sync.read(Buffer.from(artShot.png.split(',')[1], 'base64'));
  ourPpu = artShot.ppu;
  const bladeShot = JSON.parse(await shoot(true));
  oursBlades = PNG.sync.read(Buffer.from(bladeShot.png.split(',')[1], 'base64'));
  ws.close();
} finally {
  chrome.kill();
}

const shipped = PNG.sync.read(readFileSync(shippedFile));

/** Crop to the art box and resample to `h` rows (one row per art pixel) by averaging every source pixel
 *  that falls in the cell. Nearest sampling made the comparison phase-sensitive: our capture is at a
 *  different zoom from the shipped one, so each side picked a different art pixel on the same row and
 *  the diff came out as uniform edge noise instead of content. */
function toArtPx(png, outH, tag) {
  const box = artBox(png);
  const scale = box.h / outH;
  const w = Math.round(box.w / scale);
  const dst = new PNG({ width: w, height: outH });
  for (let y = 0; y < outH; y++) {
    const sy0 = box.y0 + y * scale;
    const sy1 = sy0 + scale;
    for (let x = 0; x < w; x++) {
      const sx0 = box.x0 + x * scale;
      const sx1 = sx0 + scale;
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let py = Math.floor(sy0); py < Math.min(png.height, Math.ceil(sy1)); py++) {
        for (let px = Math.floor(sx0); px < Math.min(png.width, Math.ceil(sx1)); px++) {
          const i = (py * png.width + px) * 4;
          r += png.data[i];
          g += png.data[i + 1];
          b += png.data[i + 2];
          n++;
        }
      }
      const di = (y * w + x) * 4;
      dst.data[di] = n ? Math.round(r / n) : 0;
      dst.data[di + 1] = n ? Math.round(g / n) : 0;
      dst.data[di + 2] = n ? Math.round(b / n) : 0;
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

/** Gizmo pixels (pale-blue blade or joint disc) on either side, dilated by one art pixel: both
 *  captures have the bone overlay drawn over the character, and its exact shape is editor chrome, so
 *  it must not be scored as an art difference. */
const gizmo = (() => {
  // The pale blade is only part of the overlay: it has a dark rim, and an inside outline puts that rim on
  // the art's own edge pixels, so a 1-px dilation leaves a ring of gizmo in the score. 2 is the
  // justified minimum and is the default the recorded numbers use; SMACK_GIZMO_DILATE widens it further
  // so the amount the overlay accounts for can be measured.
  const dilate = Math.max(1, Number(process.env.SMACK_GIZMO_DILATE ?? 2));
  const g = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const j = y * W + x;
      if (!a.blade[j] && !s.blade[j]) continue;
      for (let dy = -dilate; dy <= dilate; dy++) {
        for (let dx = -dilate; dx <= dilate; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          g[ny * W + nx] = 1;
        }
      }
    }
  }
  return g;
})();

/** Blade mask for a capture, over the same art box the art comparison uses. Blades are only counted
 *  near the character: after the room's hue shifted, pale room highlights satisfied the blade colour
 *  test and doubled the count. */
function masksFor(png) {
  const box = artBox(png);
  const out = new Uint8Array(oursArt.width * H);
  const art = new Uint8Array(oursArt.width * H);
  const sample = (x, y) => {
    const px = Math.min(png.width - 1, Math.round(box.x0 + (x + 0.5) * (box.w / oursArt.width)));
    const py = Math.min(png.height - 1, Math.round(box.y0 + (y + 0.5) * (box.h / H)));
    const i = (py * png.width + px) * 4;
    return [png.data[i], png.data[i + 1], png.data[i + 2]];
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < oursArt.width; x++) {
      const [r, g, b] = sample(x, y);
      art[y * oursArt.width + x] = isArt(r, g, b) ? 1 : 0;
    }
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < oursArt.width; x++) {
      const [r, g, b] = sample(x, y);
      if (!isBlade(r, g, b)) continue;
      let near = false;
      for (let dy = -2; dy <= 2 && !near; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= oursArt.width || ny >= H) continue;
          if (art[ny * oursArt.width + nx]) {
            near = true;
            break;
          }
        }
      }
      out[y * oursArt.width + x] = near ? 1 : 0;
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

// Same comparison with the bone overlay masked out: the gizmo is chrome, so the art has to be scored
// without it. A big jump here means the remaining mismatch was the overlay, not the character.
{
  let b2 = 0;
  let oo2 = 0;
  let os2 = 0;
  let scored = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const j = y * W + x;
      if (gizmo[j]) continue;
      scored++;
      const oi = (y + bestDy) * W + (x + bestDx);
      const inOurs = x + bestDx >= 0 && x + bestDx < oursArt.width && y + bestDy >= 0 && y + bestDy < H && a.art[oi];
      if (inOurs && s.art[j]) b2++;
      else if (inOurs) oo2++;
      else if (s.art[j]) os2++;
    }
  }
  const iou2 = b2 / Math.max(1, b2 + oo2 + os2);
  console.log(
    `art only (gizmo masked): IoU ${(100 * iou2).toFixed(1)}%  both ${b2}  ours only ${oo2}  shipped only ${os2}  scored ${scored} px`,
  );
}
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

// Per-region attribution: 8x8 art-pixel blocks, worst first, so a mismatch points at a body part
// instead of hiding inside one IoU number.
{
  const BS = 8;
  const rows = Math.ceil(H / BS);
  const cols = Math.ceil(W / BS);
  const blocks = [];
  for (let by = 0; by < rows; by++) {
    for (let bx = 0; bx < cols; bx++) {
      let differ = 0;
      let maskOnly = 0;
      let sum = 0;
      let count = 0;
      for (let y = by * BS; y < Math.min(H, (by + 1) * BS); y++) {
        for (let x = bx * BS; x < Math.min(W, (bx + 1) * BS); x++) {
          const j = y * W + x;
          const oi = (y + bestDy) * W + (x + bestDx);
          const inOurs = x + bestDx >= 0 && x + bestDx < oursArt.width && y + bestDy >= 0 && y + bestDy < H && a.art[oi];
          if (Boolean(inOurs) !== Boolean(s.art[j])) maskOnly++;
          const d = Math.abs(a.lum[oi] - s.lum[j]);
          sum += d;
          count++;
          if (d > 60) differ++;
        }
      }
      blocks.push({ bx, by, differ, maskOnly, mean: sum / Math.max(1, count) });
    }
  }
  const zone = (by) => (by <= 1 ? 'head' : by <= 4 ? 'upper body' : by <= 7 ? 'torso' : 'legs/feet');
  blocks.sort((p, q) => q.differ - p.differ);
  console.log('worst 8x8 art-pixel blocks (block col,row from the top-left of the art box):');
  for (const b of blocks.slice(0, 6)) {
    console.log(
      `  col ${String(b.bx).padStart(2)} row ${String(b.by).padStart(2)} (${zone(b.by).padEnd(10)}) differs ${String(b.differ).padStart(3)} px  mask-only ${String(b.maskOnly).padStart(3)}  mean |dL| ${b.mean.toFixed(0)}`,
    );
  }
  const total = blocks.reduce((acc, b) => acc + b.differ, 0);
  console.log(`  total differing pixels ${total} of ${W * H}`);
}

// Colour characterisation: is the residual a grade (uniform signed delta on flat art) or an edge phase
// (delta only on 1-px boundaries)? Flats are pixels whose 4-neighbourhood is art on both sides.
{
  const rgbAt = (png, x, y) => {
    const i = (y * png.width + Math.min(png.width - 1, x)) * 4;
    return [png.data[i], png.data[i + 1], png.data[i + 2]];
  };
  let flatN = 0;
  let edgeN = 0;
  const dF = [0, 0, 0];
  const dE = [0, 0, 0];
  const aF = [0, 0, 0];
  const aE = [0, 0, 0];
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const j = y * W + x;
      const oi = (y + bestDy) * W + (x + bestDx);
      if (!a.art[oi] || !s.art[j]) continue;
      const edge =
        !a.art[oi - 1] || !a.art[oi + 1] || !a.art[oi - W] || !a.art[oi + W] ||
        !s.art[j - 1] || !s.art[j + 1] || !s.art[j - W] || !s.art[j + W];
      const [or, og, ob] = rgbAt(oursArt, x + bestDx, y + bestDy);
      const [sr, sg, sb] = rgbAt(shipArt, x, y);
      const d = [or - sr, og - sg, ob - sb];
      if (edge) {
        edgeN++;
        for (let c = 0; c < 3; c++) {
          dE[c] += d[c];
          aE[c] += Math.abs(d[c]);
        }
      } else {
        flatN++;
        for (let c = 0; c < 3; c++) {
          dF[c] += d[c];
          aF[c] += Math.abs(d[c]);
        }
      }
    }
  }
  const fmt3 = (v, n) => (n ? v.map((q) => (q / n).toFixed(1)).join(', ') : '-');
  console.log(`flats ${flatN} px: signed mean dRGB [${fmt3(dF, flatN)}]  mean |d| [${fmt3(aF, flatN)}]`);
  console.log(`edges ${edgeN} px: signed mean dRGB [${fmt3(dE, edgeN)}]  mean |d| [${fmt3(aE, edgeN)}]`);
  const flatsTotal = dF.reduce((acc, v) => acc + Math.abs(v), 0);
  const edgesTotal = dE.reduce((acc, v) => acc + Math.abs(v), 0);
  console.log(
    `reading: ${flatsTotal > edgesTotal * 1.5 ? 'systematic grade/colour shift' : 'sub-pixel edge phase'}`,
  );
}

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
// Sub-pixel alignment: the two captures are at different zooms, so an integer-pixel alignment may be
// leaving a phase error that reads as a shape difference. Rescan with bilinear sampling in quarter
// art-pixel steps; if the IoU jumps, the residual was alignment, not the art.
if (process.env.SMACK_SUBPIXEL === '1') {
  const bil = (arr, x, y) => {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    if (x0 < 0 || y0 < 0 || x0 >= W - 1 || y0 >= H - 1) return 0;
    const v = (xx, yy) => arr[yy * W + xx];
    return (
      v(x0, y0) * (1 - fx) * (1 - fy) +
      v(x0 + 1, y0) * fx * (1 - fy) +
      v(x0, y0 + 1) * (1 - fx) * fy +
      v(x0 + 1, y0 + 1) * fx * fy
    );
  };
  let best = { dx: 0, dy: 0, iou: 0, dL: 1e9 };
  for (let dy = -1.5; dy <= 1.5001; dy += 0.25) {
    for (let dx = -1.5; dx <= 1.5001; dx += 0.25) {
      let b2 = 0;
      let oo2 = 0;
      let os2 = 0;
      let dsum = 0;
      for (let y = 1; y < H - 1; y++) {
        for (let x = 1; x < W - 1; x++) {
          const j = y * W + x;
          if (gizmo[j]) continue;
          const om = bil(a.art, x + dx, y + dy) > 0.5;
          const sm = s.art[j] === 1;
          if (om && sm) b2++;
          else if (om) oo2++;
          else if (sm) os2++;
          dsum += Math.abs(bil(a.lum, x + dx, y + dy) - s.lum[j]);
        }
      }
      const iou2 = b2 / Math.max(1, b2 + oo2 + os2);
      const dL = dsum / Math.max(1, W * H);
      if (iou2 > best.iou + 1e-9 || (Math.abs(iou2 - best.iou) < 1e-9 && dL < best.dL)) {
        best = { dx, dy, iou: iou2, dL };
      }
    }
  }
  console.log(
    `sub-pixel best dx ${best.dx.toFixed(2)} dy ${best.dy.toFixed(2)} art px -> IoU ${(100 * best.iou).toFixed(1)}%  mean |dL| ${best.dL.toFixed(1)}`,
  );
}

writeFileSync(out, PNG.sync.write(sheet));
console.log(`wrote ${out} (shipped | ours | green=both red=ours only blue=shipped only)`);
