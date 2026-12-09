// Standalone, tolerant reader for texturesDataBinary.txt, used only by survey tools.
// Differences from packages/core/src/textureIndex.ts:
//  - finds zlib streams by CMF/FLG validity, not by the literal 0x78 0x9c pair
//  - inflates with Z_SYNC_FLUSH so a stream followed by padding still decodes
//  - verifies the payload's own declared uncompressed size and record count
import { inflateSync, constants } from 'node:zlib';

export interface RawEntry {
  name: string;
  atlasIndex: number;
  x: number;
  y: number;
  w: number;
  h: number;
  tag: string;
}

export interface RawIndex {
  entries: RawEntry[];
  blocks: number[];
  declaredTotal: number;
  declaredCount: number;
}

function findStreams(buf: Buffer): Buffer[] {
  const parts: Buffer[] = [];
  for (let i = 4; i < buf.length - 1; i++) {
    const cmf = buf[i]!;
    if ((cmf & 0x0f) !== 8) continue;
    const flg = buf[i + 1]!;
    if (((cmf << 8) | flg) % 31 !== 0) continue;
    if ((flg & 0x20) !== 0) continue;
    try {
      const out = inflateSync(buf.subarray(i), { finishFlush: constants.Z_SYNC_FLUSH });
      if (out.length < 64) continue;
      parts.push(out);
      i += 2;
    } catch {
      /* not a stream start */
    }
  }
  return parts;
}

export function readBinaryIndex(buf: Buffer): RawIndex {
  if (buf.readUInt32BE(0) !== 0xc1832a9e) throw new Error('bad magic');
  const parts = findStreams(buf);
  const payload = Buffer.concat(parts);
  const declaredTotal = payload.readUInt32LE(0);
  const declaredCount = payload.readInt32LE(4);
  if (declaredTotal > payload.length || declaredTotal < payload.length - 8) {
    throw new Error(`payload size mismatch: declared ${declaredTotal}, decoded ${payload.length}`);
  }
  const entries: RawEntry[] = [];
  let p = 8;
  const readStr = (): string => {
    const len = payload.readInt32LE(p);
    p += 4;
    if (len === 0) return '';
    if (len < 0) {
      const s = payload.subarray(p, p + -len * 2).toString('utf16le').replace(/\0+$/, '');
      p += -len * 2;
      return s;
    }
    const s = payload.subarray(p, p + len).toString('latin1').replace(/\0+$/, '');
    p += len;
    return s;
  };
  for (let i = 0; i < declaredCount; i++) {
    const name = readStr();
    const atlasIndex = payload.readInt32LE(p);
    const x = payload.readInt32LE(p + 4);
    const y = payload.readInt32LE(p + 8);
    const w = payload.readInt32LE(p + 12);
    const h = payload.readInt32LE(p + 16);
    p += 20;
    const tag = readStr();
    entries.push({ name, atlasIndex, x, y, w, h, tag });
  }
  return { entries, blocks: parts.map((x) => x.length), declaredTotal, declaredCount };
}
