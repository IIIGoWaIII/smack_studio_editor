// Fixed calibration + difference map against the in-game Character Editor screenshots.
//
// Measures the character silhouette exactly from a "bare" capture (?bare=1), derives the zoom
// correction for a target height, then aligns our viewport to the game's by that silhouette and
// reports per-region error (room background, grid lines, silhouette) so the residual is a number
// rather than a description.
//
// usage: node tools/diff-viewport.mjs [game.png] [ourBare.png] [ourRoom.png] [outDir]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';

const [gamePath, barePath, oursPath, outDir = '.'] = process.argv.slice(2);
if (!gamePath || !barePath || !oursPath) {
  console.error('usage: diff-viewport [game.png] [ourBare.png] [ourRoom.png] [outDir]');
  process.exit(1);
}

// The game viewport inside the 2000x1125 editor screenshot, and the sub-rectangle that only
// contains the character (the Actions / Camera Mode panels sit to its left).
const GAME_VP = { x: 262, y: 205, w: 1476, h: 780 };
const GAME_CHAR_AREA = { x: 650, y: 265, w: 1088, h: 720 };
const GAME_GIZMO = { x: 985, y: 215, w: 40, h: 40 };

const BG_OURS = [17, 22, 29];

function read(file) {
  return PNG.sync.read(readFileSync(file));
}

function isCream(r, g, b) {
  return r > 190 && g > 190 && b > 140;
}

function isRoomGreen(r, g, b) {
  return g >= r && g >= b - 6 && Math.max(r, g, b) - Math.min(r, g, b) < 40;
}

/** Silhouette of the rig on the flat clear colour: exact, no mask heuristics. */
function bareBox(png) {
  let x0 = 1e9;
  let y0 = 1e9;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      // the capture includes the editor chrome drawn over the canvas: skip its bands
      if (y < 50) continue;
      if (y > 620 && x < 200) continue;
      const i = (y * png.width + x) * 4;
      if (png.data[i + 3] < 8) continue;
      const d =
        Math.abs(png.data[i] - BG_OURS[0]) +
        Math.abs(png.data[i + 1] - BG_OURS[1]) +
        Math.abs(png.data[i + 2] - BG_OURS[2]);
      if (d <= 8) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return { x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Character pixels only: warm (skin/hair), blue (top/skates) or the near-black line work.
 *  The room's cream grid lines are neutral-to-green and its antialiased edges are imperfectly
 *  green, so a "not room green" test would swallow them; these four tests would not. */
function isCharacter(r, g, b) {
  if (r > g + 40) return true; // skin, the darker hair shades, gold skate laces
  if (b > g + 15) return true; // the blue top and skate straps
  if (Math.max(r, g, b) < 75) return true; // the art's black line work, which is the silhouette edge
  return false;
}

/** Character box inside the game screenshot. */
function gameCharBox(png) {
  let x0 = 1e9;
  let y0 = 1e9;
  let x1 = -1;
  let y1 = -1;
  const ax0 = GAME_CHAR_AREA.x;
  const ax1 = GAME_CHAR_AREA.x + GAME_CHAR_AREA.w;
  const ay0 = GAME_CHAR_AREA.y;
  const ay1 = GAME_CHAR_AREA.y + GAME_CHAR_AREA.h;
  for (let y = ay0; y < ay1; y++) {
    for (let x = ax0; x < ax1; x++) {
      if (
        x >= GAME_GIZMO.x &&
        x < GAME_GIZMO.x + GAME_GIZMO.w &&
        y >= GAME_GIZMO.y &&
        y < GAME_GIZMO.y + GAME_GIZMO.h
      ) {
        continue;
      }
      const i = (y * png.width + x) * 4;
      if (!isCharacter(png.data[i], png.data[i + 1], png.data[i + 2])) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return { x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

const game = read(gamePath);
const bare = read(barePath);
const ours = read(oursPath);
const gBox = gameCharBox(game);
const oBox = bareBox(bare);

const gVpY = GAME_VP.y;
const gCharH = gBox.h;
const ratioGame = gCharH / GAME_VP.h;
const ratioOurs = oBox.h / ours.height;

console.log(`game character  ${gBox.w}x${gBox.h} at (${gBox.x0},${gBox.y0})  ratio ${ratioGame.toFixed(3)}`);
console.log(`our  character  ${oBox.w}x${oBox.h} at (${oBox.x0},${oBox.y0})  ratio ${ratioOurs.toFixed(3)}`);

const TARGET = 0.845;
if (process.argv[5] === '--calibrate') {
  const factor = ratioOurs / TARGET;
  console.log(`\nzoom correction for ${TARGET}: x${factor.toFixed(4)}  (height ${oBox.h} -> ${Math.round(oBox.h / factor)})`);
}

// --- align our viewport to the game's by the character box -------------------------------
// Scale ours so the silhouettes are the same height, then translate so the boxes coincide.
const k = gBox.h / oBox.h;
const dstW = Math.round(ours.width * k);
const dstH = Math.round(ours.height * k);
const baseOffX = gBox.x0 - Math.round(oBox.x0 * k);
const baseOffY = gBox.y0 - Math.round(oBox.y0 * k);
const vpX = GAME_VP.x;
const vpY = GAME_VP.y;

/** Sample our (scaled, translated) viewport at game-viewport coordinates. */
function makeSampler(offX, offY) {
  return (x, y) => {
    const sx = Math.floor((x - offX) / k);
    const sy = Math.floor((y - offY) / k);
    if (sx < 0 || sy < 0 || sx >= ours.width || sy >= ours.height) return null;
    const i = (sy * ours.width + sx) * 4;
    return [ours.data[i], ours.data[i + 1], ours.data[i + 2]];
  };
}

const isUi = (x, y) => (x < 640 && y < 385) || (x < 570 && y > 820);

/** Mean |error| over a subsampled grid, for registration only. */
function fastError(offX, offY, step) {
  const sample = makeSampler(offX, offY);
  let se = 0;
  let n = 0;
  for (let y = vpY; y < vpY + GAME_VP.h; y += step) {
    for (let x = vpX; x < vpX + GAME_VP.w; x += step) {
      if (isUi(x, y)) continue;
      const o = sample(x, y);
      if (!o) continue;
      const i = (y * game.width + x) * 4;
      se += (Math.abs(game.data[i] - o[0]) + Math.abs(game.data[i + 1] - o[1]) + Math.abs(game.data[i + 2] - o[2])) / 3;
      n += 1;
    }
  }
  return n ? se / n : Infinity;
}

// Registration is pinned to the character box by default, so consecutive measurements differ
// only by what changed in the scene. `--search` opts into a free translation search (it can
// trade regions against each other, which makes the whole-image number unattributable).
const SEARCH = process.argv.includes('--search');

let best = { x: baseOffX, y: baseOffY, e: fastError(baseOffX, baseOffY, 4) };
if (SEARCH) {
  for (let pass = 0; pass < 2; pass++) {
    const span = pass === 0 ? 48 : 8;
    const step = pass === 0 ? 8 : 2;
    const centre = { ...best };
    for (let dx = -span; dx <= span; dx += step) {
      for (let dy = -span; dy <= span; dy += step) {
        const x = centre.x + dx;
        const y = centre.y + dy;
        const e = fastError(x, y, 4);
        if (e < best.e) best = { x, y, e };
      }
    }
  }
}
const offX = best.x;
const offY = best.y;
const sampleOurs = makeSampler(offX, offY);
console.log(
  `registration: character-box offset ${baseOffX},${baseOffY} -> best ${offX},${offY} (MAE ${best.e.toFixed(1)})`,
);

// --- per-region error over the game viewport --------------------------------------------
const regions = {
  'room background': { n: 0, se: 0 },
  'grid lines': { n: 0, se: 0 },
  silhouette: { n: 0, se: 0 },
};
let allN = 0;
let allSe = 0;

for (let y = vpY; y < vpY + GAME_VP.h; y++) {
  for (let x = vpX; x < vpX + GAME_VP.w; x++) {
    // ignore the game's own UI panels inside the viewport
    const inActions = x < 640 && y < 385;
    const inCamera = x < 570 && y > 820;
    if (inActions || inCamera) continue;
    const i = (y * game.width + x) * 4;
    const gr = game.data[i];
    const gg = game.data[i + 1];
    const gb = game.data[i + 2];
    const o = sampleOurs(x, y);
    if (!o) continue;
    const err = (Math.abs(gr - o[0]) + Math.abs(gg - o[1]) + Math.abs(gb - o[2])) / 3;
    allN += 1;
    allSe += err;
    let key;
    if (isCream(gr, gg, gb)) key = 'grid lines';
    else if (isRoomGreen(gr, gg, gb)) key = 'room background';
    else key = 'silhouette';
    regions[key].n += 1;
    regions[key].se += err;
  }
}

console.log('\nper-region mean |error| (0-255) after align+scale:');
for (const [name, r] of Object.entries(regions)) {
  if (!r.n) continue;
  console.log(`  ${name.padEnd(16)} n=${String(r.n).padStart(7)}  MAE ${(r.se / r.n).toFixed(1)}`);
}
console.log(`  ${'whole viewport'.padEnd(16)} n=${String(allN).padStart(7)}  MAE ${(allSe / allN).toFixed(1)}`);

// --- artefacts: aligned pair + amplified difference -------------------------------------
mkdirSync(outDir, { recursive: true });
const W = GAME_VP.w;
const H = GAME_VP.h;
const pair = new PNG({ width: W * 2 + 12, height: H });
const diff = new PNG({ width: W, height: H });
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const gi = ((y + vpY) * game.width + (x + vpX)) * 4;
    const pi = (y * pair.width + x) * 4;
    pair.data[pi] = game.data[gi];
    pair.data[pi + 1] = game.data[gi + 1];
    pair.data[pi + 2] = game.data[gi + 2];
    pair.data[pi + 3] = 255;
    const o = sampleOurs(x + vpX, y + vpY) ?? [0, 0, 0];
    const qi = (y * pair.width + x + W + 12) * 4;
    pair.data[qi] = o[0];
    pair.data[qi + 1] = o[1];
    pair.data[qi + 2] = o[2];
    pair.data[qi + 3] = 255;
    const e =
      (Math.abs(game.data[gi] - o[0]) +
        Math.abs(game.data[gi + 1] - o[1]) +
        Math.abs(game.data[gi + 2] - o[2])) /
      3;
    const amp = Math.min(255, Math.round(e * 3));
    const di = (y * W + x) * 4;
    diff.data[di] = amp;
    diff.data[di + 1] = amp > 90 ? 255 - amp : 0;
    diff.data[di + 2] = 0;
    diff.data[di + 3] = 255;
  }
}
writeFileSync(join(outDir, 'diff-viewport-pair.png'), PNG.sync.write(pair));
writeFileSync(join(outDir, 'diff-viewport-map.png'), PNG.sync.write(diff));
console.log(`\nwrote ${join(outDir, 'diff-viewport-pair.png')} and diff-viewport-map.png`);
console.log(`alignment: scale ${k.toFixed(3)}, offset ${offX},${offY}, ours scaled to ${dstW}x${dstH}`);
