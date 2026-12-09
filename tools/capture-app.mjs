// Capture the running app with headless Chrome over CDP, waiting for the character to load.
// usage: node tools/capture-app.mjs <url> <out.png> [width] [height]
// env: CAPTURE_DPR=1.25 emulates a 125% display (what a HiDPI desktop actually looks like).
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [url, out, wArg, hArg] = process.argv.slice(2);
const width = Number(wArg ?? 1600);
const height = Number(hArg ?? 1000);
const dpr = Number(process.env.CAPTURE_DPR ?? 1);
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const profile = mkdtempSync(join(tmpdir(), 'smack-chrome-'));
const port = 9223;

const chrome = spawn(CHROME, [
  '--headless=new',
  '--no-sandbox',
  `--user-data-dir=${profile}`,
  `--remote-debugging-port=${port}`,
  `--window-size=${width},${height}`,
  '--disable-gpu',
  '--enable-unsafe-swiftshader',
  '--hide-scrollbars',
  'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitJson() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (r.ok) return r.json();
    } catch {
      // not up yet
    }
    await sleep(250);
  }
  throw new Error('chrome devtools never came up');
}

const version = await waitJson();
const targetRes = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
const target = await targetRes.json();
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
await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile: false });

async function evalJs(expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  return r.result?.result?.value;
}

let ready = false;
for (let i = 0; i < 120; i++) {
  const text = await evalJs(
    `(document.querySelector('.status')?.textContent ?? '') + '|' + (document.querySelector('.overlay')?.textContent ?? '')`,
  );
  if (typeof text === 'string' && text.includes('/')) {
    ready = true;
    break;
  }
  await sleep(500);
}
if (!ready) console.error('warning: character did not report ready; capturing anyway');
await sleep(3000);

// optional 6th arg: "click:<label>" presses the first button whose text matches
// or "eval:<js>" runs a script (used to drive the store for state screenshots)
const action = process.argv[7];
if (action?.startsWith('click:')) {
  const label = action.slice(6);
  const hit = await evalJs(`(() => {
    const b = [...document.querySelectorAll('button')].find((el) => el.textContent?.trim() === ${JSON.stringify(label)});
    if (!b) return false;
    b.click();
    return true;
  })()`);
  console.log('clicked', label, hit);
  await sleep(1500);
} else if (action?.startsWith('eval:')) {
  const result = await evalJs(action.slice(5));
  console.log('eval:', typeof result === 'object' ? JSON.stringify(result) : result);
  await sleep(1500);
}

// optional 5th arg: "canvas" clips the shot to the 3D viewport element
let clip;
const scope = process.argv[6];
if (scope === 'canvas') {
  const rect = await evalJs(`(() => {
    const c = document.querySelector('canvas');
    if (!c) return null;
    const r = c.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  })()`);
  if (!rect) throw new Error('no canvas element found');
  clip = { ...rect, scale: 1 };
  console.log('canvas clip', JSON.stringify(clip));
}

const shot = await send('Page.captureScreenshot', clip ? { format: 'png', clip } : { format: 'png' });
if (!shot.result?.data) throw new Error('no screenshot data');
writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
console.log(`wrote ${out} (${width}x${height} @${dpr}) chrome ${version.Browser} ready=${ready}`);

ws.close();
chrome.kill();
