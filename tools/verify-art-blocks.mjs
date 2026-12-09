// Regression check for the pixel-art pipeline: read the WebGL canvas back at a given device pixel
// ratio and report the run lengths of one colour through the character. A correct pipeline gives
// runs that are all the same width (one uniformly sized block per art pixel) and no 1 px seams.
//
// The screenshot path is not a valid witness at fractional DPR: headless Chrome rasterises the page
// at 1x and resamples the capture, which puts a blended pixel back into every block. Reading the
// canvas bypasses the compositor and shows what the renderer actually drew.
//
// usage: node tools/verify-art-blocks.mjs [url] [dpr]
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';

const url = process.argv[2] ?? 'http://localhost:5273/';
const dpr = Number(process.argv[3] ?? 1);
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const port = 9253;
const profile = mkdtempSync(join(tmpdir(), 'smack-blocks-'));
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
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: dpr, mobile: false });

  for (let i = 0; i < 80; i++) {
    const r = await send('Runtime.evaluate', {
      expression: '!!window.__stage && window.__stage.sprites.size > 0',
      returnByValue: true,
    });
    if (r.result?.result?.value) break;
    await sleep(300);
  }
  await sleep(1200);

  const probe = await send('Runtime.evaluate', {
    expression: `(() => {
      const s = window.__stage;
      s.render();
      const c = s.renderer.domElement;
      return JSON.stringify({
        scale: s.canvas2d.scale,
        buffer: s.buffer,
        canvas: [c.width, c.height],
        css: [c.getBoundingClientRect().width, c.getBoundingClientRect().height],
        pixelRatio: s.renderer.getPixelRatio(),
        url: c.toDataURL('image/png'),
      });
    })()`,
    returnByValue: true,
  });
  const data = JSON.parse(probe.result?.result?.value ?? '{}');
  if (!data.url?.startsWith('data:image/png;base64,')) throw new Error('canvas readback failed');
  const img = PNG.sync.read(Buffer.from(data.url.split(',')[1], 'base64'));

  // Runs of one colour through the character's skin and hair (warm pixels only, so the room's teal
  // and the near-black line work stay out).
  const at = (x, y) => {
    const i = (y * img.width + x) * 4;
    return [img.data[i], img.data[i + 1], img.data[i + 2]];
  };
  const hist = new Map();
  for (let y = Math.round(img.height * 0.2); y < Math.round(img.height * 0.8); y++) {
    let run = 0;
    let prev = null;
    for (let x = Math.round(img.width * 0.2); x < Math.round(img.width * 0.52); x++) {
      const [r, g, b] = at(x, y);
      const warm = r > 120 && r > g + 10 && g > b + 5;
      const key = warm ? `${r},${g},${b}` : null;
      if (key !== null && key === prev) run++;
      else {
        if (prev !== null && run > 0) hist.set(run, (hist.get(run) ?? 0) + 1);
        run = key === null ? 0 : 1;
        prev = key;
      }
    }
  }
  const top = [...hist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const unit = data.scale;
  const offUnit = top.filter(([len]) => len % unit !== 0).reduce((sum, [, n]) => sum + n, 0);
  const total = [...hist.values()].reduce((a, b) => a + b, 0);

  console.log(`${url} @${dpr}`);
  console.log(`  canvas ${img.width}x${img.height} device px, css ${data.css?.map((v) => v.toFixed(1)).join('x')}, scale ${unit} device px per art px`);
  console.log(`  run histogram: ${top.map(([l, n]) => `${l}px x${n}`).join(', ')}`);
  console.log(`  runs that are not a multiple of ${unit}: ${total ? ((offUnit / total) * 100).toFixed(1) : '0'}%`);
  ws.close();
  if (total && offUnit / total > 0.02) {
    console.error('FAIL: art pixels are being resampled');
    process.exitCode = 1;
  }
} finally {
  chrome.kill();
}
