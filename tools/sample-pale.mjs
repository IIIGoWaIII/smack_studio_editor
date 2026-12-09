// Print the dominant pale colours inside a capture's art box, to identify the bone blade's actual RGB
// on each side so the blade-coverage metric can use one matched predicate.
// usage: node tools/sample-pale.mjs <a.png> [b.png ...]
import fs from 'node:fs';
import { PNG } from 'pngjs';
import { artBox } from './measure-art-box.mjs';

for (const file of process.argv.slice(2)) {
  const png = PNG.sync.read(fs.readFileSync(file));
  const box = artBox(png);
  const hist = new Map();
  for (let y = box.y0; y < box.y0 + box.h; y++) {
    for (let x = box.x0; x < box.x0 + box.w; x++) {
      const i = (y * png.width + x) * 4;
      const r = png.data[i];
      const g = png.data[i + 1];
      const b = png.data[i + 2];
      if (r + g + b < 560) continue; // pale only
      const k = `${r},${g},${b}`;
      hist.set(k, (hist.get(k) ?? 0) + 1);
    }
  }
  const top = [...hist.entries()].sort((p, q) => q[1] - p[1]).slice(0, 6);
  console.log(`${(file.split(/[\\/]/).pop() ?? file).slice(-28)} box ${box.w}x${box.h}`);
  for (const [k, n] of top) {
    const [r, g, b] = k.split(',').map(Number);
    console.log(`   rgb(${k}) x${String(n).padStart(5)}  b-r ${String(b - r).padStart(4)}  g-r ${String(g - r).padStart(4)}`);
  }
}
