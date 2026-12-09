// Measure the character's silhouette in a capture: warm-art bbox (skin, hair, metal) and the ratio.
// Shared by the 3D look comparison so ours and the shipped editor's numbers are produced the same way.
// usage: node tools/measure-art-box.mjs <a.png> [b.png ...]
import fs from 'node:fs';
import { PNG } from 'pngjs';

/** Warm-art bounding box inside the viewport area of a capture. */
export function artBox(png) {
  const rx0 = Math.round(png.width * 0.18);
  const rx1 = Math.round(png.width * 0.75);
  const ry0 = Math.round(png.height * 0.12);
  const ry1 = Math.round(png.height * 0.92);
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -1;
  let y1 = -1;
  let n = 0;
  for (let y = ry0; y < ry1; y++) {
    for (let x = rx0; x < rx1; x++) {
      const i = (y * png.width + x) * 4;
      const r = png.data[i];
      const g = png.data[i + 1];
      const b = png.data[i + 2];
      // Warm art against the cool room, excluding the white grid lines, the pale bone blades and the
      // editor's saturated axis gizmo (its red arm reads as warm skin otherwise and inflates the box).
      const warm =
        r > 120 &&
        r - b > 30 &&
        r - g > 10 &&
        r - g < 120 &&
        !(r > 225 && g > 225 && b > 215);
      if (!warm) continue;
      n++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < x0) return { x0: 0, y0: 0, w: png.width, h: png.height, n };
  return { x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1, n };
}

if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('/measure-art-box.mjs')) {
  for (const file of process.argv.slice(2)) {
    const png = PNG.sync.read(fs.readFileSync(file));
    const b = artBox(png);
    const name = (file.split(/[\\/]/).pop() ?? file).padEnd(12);
    console.log(
      `${name} art px ${String(b.n).padStart(7)}  box ${b.w}x${b.h}  w/h ${(b.w / b.h).toFixed(3)}  h/viewport ${(b.h / png.height).toFixed(3)}`,
    );
  }
}
