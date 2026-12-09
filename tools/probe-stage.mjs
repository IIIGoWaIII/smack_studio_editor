// Inspects a live stage through the debug handle the app exposes on window.__stage.
// usage: node tools/probe-stage.mjs <url> <expression>
// The expression is evaluated with `s` bound to window.__stage.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [url, expression] = process.argv.slice(2);
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const profile = mkdtempSync(join(tmpdir(), 'smack-probe-'));
const port = 9224;
const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--no-sandbox',
    `--user-data-dir=${profile}`,
    `--remote-debugging-port=${port}`,
    '--window-size=1600,1000',
    '--disable-gpu',
    '--enable-unsafe-swiftshader',
    '--hide-scrollbars',
    'about:blank',
  ],
  { stdio: 'ignore' },
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

for (let i = 0; i < 60; i++) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/json/version`);
    if (r.ok) break;
  } catch {
    // not up yet
  }
  await sleep(250);
}
const target = await (
  await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })
).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => {
  ws.addEventListener('open', res);
  ws.addEventListener('error', rej);
});
let nextId = 1;
const pending = new Map();
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const id = nextId++;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
await send('Runtime.enable');
const evalJs = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) return { error: r.result.exceptionDetails.text };
  return r.result?.result?.value;
};
for (let i = 0; i < 120; i++) {
  const ready = await evalJs(`document.querySelector('.overlay')?.textContent ?? ''`);
  if (typeof ready === 'string' && ready.includes('frame')) break;
  await sleep(500);
}
await sleep(2500);
const out = await evalJs(`(() => { const s = window.__stage; ${expression} })()`);
console.log(JSON.stringify(out, null, 1));
const shotArg = process.argv[4];
if (shotArg) {
  await send('Page.enable');
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(shotArg, Buffer.from(shot.result.data, 'base64'));
  console.log(`wrote ${shotArg}`);
}
ws.close();
chrome.kill();
