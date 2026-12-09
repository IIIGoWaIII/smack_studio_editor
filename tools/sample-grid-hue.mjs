// Sample the room grid colours out of a shipped-editor capture and report the hue shift that would
// reproduce them from our fitted teal, so the grid hue default can be measured instead of guessed.
//
// usage: node tools/sample-grid-hue.mjs <shipped.png>
import fs from 'node:fs';
import { PNG } from 'pngjs';

const file = process.argv[2];
const png = PNG.sync.read(fs.readFileSync(file));

const rgbToHsl = (r, g, b) => {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / d + 2) / 6;
  else h = ((rn - gn) / d + 4) / 6;
  return { h, s, l };
};

// The room fills the frame behind the character: sample the wall band left of the rig, and the floor
// band below it, away from the character's shadow.
const regions = {
  wall: { x0: 0.03, x1: 0.18, y0: 0.35, y1: 0.45 },
  floor: { x0: 0.02, x1: 0.12, y0: 0.85, y1: 0.95 },
};

for (const [name, r] of Object.entries(regions)) {
  const base = [];
  const line = [];
  for (let y = Math.round(png.height * r.y0); y < Math.round(png.height * r.y1); y++) {
    for (let x = Math.round(png.width * r.x0); x < Math.round(png.width * r.x1); x++) {
      const i = (y * png.width + x) * 4;
      const R = png.data[i];
      const G = png.data[i + 1];
      const B = png.data[i + 2];
      const lum = 0.299 * R + 0.587 * G + 0.114 * B;
      // Bright neutral-ish pixels are the grid lines; mid tones are the wall itself.
      if (lum > 200 && Math.abs(R - B) < 60) line.push((R << 16) | (G << 8) | B);
      else if (lum > 40 && lum < 190) base.push((R << 16) | (G << 8) | B);
    }
  }
  const median = (list) => {
    if (!list.length) return null;
    const ch = [16, 8, 0].map((sh) => {
      const vals = list.map((v) => (v >> sh) & 255).sort((p, q) => p - q);
      return vals[Math.floor(vals.length / 2)];
    });
    return { r: ch[0], g: ch[1], b: ch[2] };
  };
  const b = median(base);
  const l = median(line);
  const bh = b ? rgbToHsl(b.r, b.g, b.b) : null;
  const lh = l ? rgbToHsl(l.r, l.g, l.b) : null;
  console.log(
    `${name}: base ${b ? `rgb(${b.r},${b.g},${b.b})` : 'none'} ${bh ? `hue ${(bh.h * 360).toFixed(0)} sat ${(bh.s * 100).toFixed(0)}%` : ''}  line ${
      l ? `rgb(${l.r},${l.g},${l.b}) hue ${(lh.h * 360).toFixed(0)}` : 'none'
    }  samples ${base.length}/${line.length}`,
  );
}

// Our fitted teal, for the hue delta.
const ours = [
  ['wall', 0x5f8577],
  ['floor', 0x629486],
];
for (const [name, hex] of ours) {
  const r = (hex >> 16) & 255;
  const g = (hex >> 8) & 255;
  const b = hex & 255;
  const h = rgbToHsl(r, g, b);
  console.log(`ours ${name}: rgb(${r},${g},${b}) hue ${(h.h * 360).toFixed(0)} sat ${(h.s * 100).toFixed(0)}%`);
}
