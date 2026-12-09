// Report the viewport's fitted numbers from a screenshot, so "it looks right" has evidence.
// usage: node tools/verify-look.mjs <img.png> [--stage-top=40] [--stage-h=680]
// Prints: art block size, major wall grid pitch, wall luminance range.
// The floor seam is not measured here: it is verified by projecting the room origin through the
// camera (see docs/08-viewport-look.md), because a screenshot cannot tell a seam from a shadow.
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const file = process.argv[2];
if (!file) {
  console.error('usage: node tools/verify-look.mjs <img.png>');
  process.exit(2);
}
const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? Number(hit.split('=')[1]) : fallback;
};
const img = PNG.sync.read(readFileSync(file));
const at = (x, y) => {
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
};
const lum = (x, y) => {
  const [r, g, b] = at(x, y);
  return 0.299 * r + 0.587 * g + 0.114 * b;
};

const stageTop = arg('stage-top', 40);
const stageH = arg('stage-h', Math.round(img.height * 0.6));

// Art block size: longest run of one colour through the character's skin and hair. Warm only, so
// the room's teal and the vignetted corners never count, and near-black line work stays out.
const hist = new Map();
const bx0 = Math.round(img.width * 0.2);
const bx1 = Math.round(img.width * 0.52);
for (let y = stageTop + Math.round(stageH * 0.15); y < stageTop + Math.round(stageH * 0.8); y++) {
  let run = 0;
  let prev = null;
  for (let x = bx0; x < bx1; x++) {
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
const top = [...hist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);

// Major wall pitch: the modal gap between bright vertical lines, ignoring the dim half-cell lines.
// The row sits below the top light bar and above the floor seam, and the scan stops before the
// character so its silhouette never counts as a line.
const row = stageTop + Math.round(stageH * 0.3);
const gx0 = Math.round(img.width * 0.02);
const gx1 = Math.round(img.width * 0.45);
const vals = [];
for (let x = gx0; x < gx1; x++) vals.push(lum(x, row));
const thr = Math.min(...vals) + (Math.max(...vals) - Math.min(...vals)) * 0.7;
const centres = [];
let run = null;
for (let i = 0; i < vals.length; i++) {
  if (vals[i] >= thr && run === null) run = i;
  if (vals[i] < thr && run !== null) {
    centres.push(gx0 + (run + i - 1) / 2);
    run = null;
  }
}
const dhist = new Map();
for (let i = 1; i < centres.length; i++) {
  const d = Math.round(centres[i] - centres[i - 1]);
  if (d < 40) continue;
  dhist.set(d, (dhist.get(d) ?? 0) + 1);
}
const pitch = [...dhist.entries()].sort((a, b) => b[1] - a[1])[0];

// Wall luminance range, measured above the character's head.
const lums = [];
for (let y = stageTop + 40; y < stageTop + stageH * 0.45; y += 2) {
  for (let x = gx0; x < gx1; x += 2) lums.push(lum(x, y));
}
lums.sort((a, b) => a - b);
const p = (q) => lums[Math.floor(lums.length * q)].toFixed(0);

console.log(`${file}  ${img.width}x${img.height}`);
console.log(`  art block       ${top.map(([l, n]) => `${l}px x${n}`).join(', ')}   [shipped editor 4.94]`);
console.log(`  wall grid pitch ${pitch ? `${pitch[0]} px (x${pitch[1]})` : '?'}   [shipped editor 78]`);
console.log(`  wall luminance p10/p50/p90/p99 ${p(0.1)}/${p(0.5)}/${p(0.9)}/${p(0.99)}   [shipped editor ~106/125/235/253]`);
