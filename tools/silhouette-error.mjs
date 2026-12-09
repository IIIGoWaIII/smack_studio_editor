// Splits the silhouette diff into rim (outline) and interior, to see which term dominates.
//
// usage: node tools/silhouette-error.mjs <game.png> <ourBare.png> <ourRoom.png>
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const [gamePath, barePath, roomPath] = process.argv.slice(2);
const game = PNG.sync.read(readFileSync(gamePath));
const bare = PNG.sync.read(readFileSync(barePath));
const room = PNG.sync.read(readFileSync(roomPath));

// Pinned registration printed by tools/diff-viewport.mjs: game_px = ours_px * K + OFF.
const K = 1.129;
const OFFX = 284;
const OFFY = 235;
const BG = [17, 22, 29];

const isCream = (r, g, b) => r > 190 && g > 190 && b > 140;
const isRoomGreen = (r, g, b) => g >= r && g >= b - 6 && Math.max(r, g, b) - Math.min(r, g, b) < 40;

function ourChar(x, y) {
  const i = (y * bare.width + x) * 4;
  return (
    Math.abs(bare.data[i] - BG[0]) + Math.abs(bare.data[i + 1] - BG[1]) + Math.abs(bare.data[i + 2] - BG[2]) > 8
  );
}

/** True when every pixel within `r` of (x,y) is character: i.e. not on the rim. */
function interior(x, y, r) {
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const sx = x + dx;
      const sy = y + dy;
      if (sx < 0 || sy < 0 || sx >= bare.width || sy >= bare.height) return false;
      if (!ourChar(sx, sy)) return false;
    }
  }
  return true;
}

const stats = {
  rim: { n: 0, se: 0, dr: 0, dg: 0, db: 0 },
  interior: { n: 0, se: 0, dr: 0, dg: 0, db: 0 },
};

for (let gy = 205; gy < 985; gy++) {
  for (let gx = 262; gx < 1738; gx++) {
    const gi = (gy * game.width + gx) * 4;
    const gr = game.data[gi];
    const gg = game.data[gi + 1];
    const gb = game.data[gi + 2];
    if (isCream(gr, gg, gb) || isRoomGreen(gr, gg, gb)) continue; // not the character

    const ox = Math.floor((gx - OFFX) / K);
    const oy = Math.floor((gy - OFFY) / K);
    if (ox < 0 || oy < 0 || ox >= room.width || oy >= room.height) continue;
    const oi = (oy * room.width + ox) * 4;
    const or = room.data[oi];
    const og = room.data[oi + 1];
    const ob = room.data[oi + 2];
    const err = (Math.abs(gr - or) + Math.abs(gg - og) + Math.abs(gb - ob)) / 3;

    const bucket = interior(ox, oy, 2) ? stats.interior : stats.rim;
    bucket.n += 1;
    bucket.se += err;
    bucket.dr += or - gr;
    bucket.dg += og - gg;
    bucket.db += ob - gb;
  }
}

for (const [name, s] of Object.entries(stats)) {
  if (!s.n) continue;
  console.log(
    `${name.padEnd(9)} n=${String(s.n).padStart(7)}  MAE ${(s.se / s.n).toFixed(1).padStart(5)}  ` +
      `mean signed delta (ours - game) ` +
      `${(s.dr / s.n).toFixed(1).padStart(6)},${(s.dg / s.n).toFixed(1).padStart(6)},${(s.db / s.n).toFixed(1).padStart(6)}`,
  );
}
