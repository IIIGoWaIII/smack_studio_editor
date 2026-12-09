// Side-by-side of the game screenshot crop and our headless render.
import { readFileSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const [, gamePath, ourPath, outPath, cropArg] = process.argv;
const [cx, cy, cw, ch] = (cropArg ?? '640,180,640,820').split(',').map(Number);

// Some attachments carry trailing bytes after IEND; pngjs rejects those.
function readPng(file) {
  const b = readFileSync(file);
  const iend = Buffer.from([0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
  const i = b.lastIndexOf(iend);
  return PNG.sync.read(i >= 0 ? b.subarray(0, i + 8) : b);
}

const game = readPng(gamePath);
const ours = readPng(ourPath);

const crop = new PNG({ width: cw, height: ch });
for (let y = 0; y < ch; y++) {
  for (let x = 0; x < cw; x++) {
    const s = ((cy + y) * game.width + (cx + x)) * 4;
    const d = (y * cw + x) * 4;
    crop.data[d] = game.data[s];
    crop.data[d + 1] = game.data[s + 1];
    crop.data[d + 2] = game.data[s + 2];
    crop.data[d + 3] = 255;
  }
}

const scale = ch / ours.height;
const ow = Math.round(ours.width * scale);
const scaled = new PNG({ width: ow, height: ch });
for (let y = 0; y < ch; y++) {
  for (let x = 0; x < ow; x++) {
    const sy = Math.min(ours.height - 1, Math.floor(y / scale));
    const sx = Math.min(ours.width - 1, Math.floor(x / scale));
    const s = (sy * ours.width + sx) * 4;
    const d = (y * ow + x) * 4;
    scaled.data[d] = ours.data[s];
    scaled.data[d + 1] = ours.data[s + 1];
    scaled.data[d + 2] = ours.data[s + 2];
    scaled.data[d + 3] = 255;
  }
}

const gap = 12;
const out = new PNG({ width: cw + gap + ow, height: ch });
out.data.fill(20);
const blit = (src, ox) => {
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const s = (y * src.width + x) * 4;
      const d = (y * out.width + (ox + x)) * 4;
      out.data[d] = src.data[s];
      out.data[d + 1] = src.data[s + 1];
      out.data[d + 2] = src.data[s + 2];
    }
  }
};
blit(crop, 0);
blit(scaled, cw + gap);
writeFileSync(outPath, PNG.sync.write(out));
console.log(`wrote ${outPath} (${out.width}x${out.height}) game left, ours right`);
