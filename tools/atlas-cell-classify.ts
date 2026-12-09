// Classify every 256x256 cell of atlas0: colour art vs grayscale companion map.
// A depth/boneWeight map has r==g==b; albedo art does not.
import { readFileSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const src = PNG.sync.read(readFileSync('Ari-character_ref/atlas0.png'));
const rows: string[] = [];
for (let cy = 0; cy < 16; cy++) {
  let row = '';
  for (let cx = 0; cx < 16; cx++) {
    let gray = 0;
    let colour = 0;
    let opaque = 0;
    let sum = 0;
    let sq = 0;
    for (let yy = 0; yy < 256; yy++) {
      for (let xx = 0; xx < 256; xx++) {
        const p = ((cy * 256 + yy) * src.width + (cx * 256 + xx)) * 4;
        const a = src.data[p + 3]!;
        if (a > 8) {
          opaque++;
          const r = src.data[p]!;
          const g = src.data[p + 1]!;
          const b = src.data[p + 2]!;
          if (r === g && g === b) {
            gray++;
            sum += r;
            sq += r * r;
          } else colour++;
        }
      }
    }
    const n = 256 * 256;
    const mean = gray ? sum / gray : 0;
    const sd = gray ? Math.sqrt(Math.max(0, sq / gray - mean * mean)) : 0;
    let tag = '.';
    if (opaque === 0) tag = ' ';
    else if (colour > gray * 4) tag = 'A'; // art
    else if (gray > 1000) tag = sd > 4 ? 'D' : 'F'; // depth-like vs flat fill
    else tag = 'a';
    row += tag;
    if (tag === 'D')
      rows.push(`cell(${cx},${cy}) depth-like mean=${mean.toFixed(1)} sd=${sd.toFixed(1)} gray=${gray}`);
  }
  console.log(`${String(cy).padStart(2)} ${row}`);
}
console.log('\nlegend: A=colour art, D=grayscale with variance, F=flat grayscale, a=small/gray, . = empty');
console.log(`\n${rows.join('\n')}`);
