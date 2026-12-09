// Page fill: sum of rect areas per page vs page pixels, plus 256-cell occupancy.
// Usage: npx tsx tools/page-fill.ts <dir>
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readBinaryIndex } from './textureIndexRaw';

const dir = process.argv[2]!;
const list = readBinaryIndex(readFileSync(join(dir, 'texturesDataBinary.txt'))).entries;
for (const f of readdirSync(dir).filter((x) => /^atlas\d+\.png$/.test(x)).sort()) {
  const b = readFileSync(join(dir, f));
  const W = b.readUInt32BE(16);
  const H = b.readUInt32BE(20);
  const page = Number(/atlas(\d+)/.exec(f)![1]);
  const es = list.filter((e) => e.atlasIndex === page);
  if (!es.length) continue;
  const area = es.reduce((a, e) => a + e.w * e.h, 0);
  const cells = es.filter((e) => e.w === 256 && e.h === 256).length;
  console.log(
    `${f} ${W}x${H}: entries=${es.length} cells256=${cells} (${((cells / ((W / 256) * (H / 256))) * 100).toFixed(1)}% of grid) rectArea=${area} pagePixels=${W * H} fill=${((area / (W * H)) * 100).toFixed(1)}%`,
  );
}
