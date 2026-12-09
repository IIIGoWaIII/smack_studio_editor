// Synchronous zlib and PNG primitives.
//
// The atlas index and the PNG pages both need zlib, and the index writer has to be
// synchronous (it returns bytes, not a promise) so it can run inside a React event
// handler. `CompressionStream` is async and `node:zlib` is not browser code, so this
// module emits a *stored* deflate stream: a valid RFC 1950 zlib stream whose deflate
// blocks are BTYPE=00. It is byte-for-byte readable by any inflate, including the
// game's UE `FArchive` decompressor, at the cost of no compression. Node callers that
// want real compression can pass `node:zlib`'s `deflateSync` to the writer instead.

const ADLER_MOD = 65521;
const STORED_BLOCK_MAX = 0xffff;

/** Adler-32 of `data`, the zlib stream trailer. */
export function adler32(data: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < data.length; i++) {
    a = (a + data[i]!) % ADLER_MOD;
    b = (b + a) % ADLER_MOD;
  }
  return ((b << 16) | a) >>> 0;
}

let crcTable: Uint32Array | null = null;

function getCrcTable(): Uint32Array {
  if (crcTable) return crcTable;
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  crcTable = table;
  return table;
}

/** CRC-32 of `data`, used by every PNG chunk. */
export function crc32(data: Uint8Array): number {
  const table = getCrcTable();
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = table[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Compress `data` into a zlib stream made of stored deflate blocks.
 *
 * Output is valid zlib (`0x78 0x01` header, 65,535-byte stored blocks, Adler-32
 * trailer) and inflates to exactly `data`. Deterministic and dependency free.
 */
export function zlibStored(data: Uint8Array): Uint8Array {
  const blocks = Math.max(1, Math.ceil(data.length / STORED_BLOCK_MAX));
  const out = new Uint8Array(2 + blocks * 5 + data.length + 4);
  let p = 0;
  out[p++] = 0x78;
  out[p++] = 0x01;
  for (let b = 0; b < blocks; b++) {
    const start = b * STORED_BLOCK_MAX;
    const len = Math.min(STORED_BLOCK_MAX, data.length - start);
    const final = b === blocks - 1 ? 1 : 0;
    out[p++] = final;
    out[p++] = len & 0xff;
    out[p++] = (len >>> 8) & 0xff;
    out[p++] = ~len & 0xff;
    out[p++] = (~len >>> 8) & 0xff;
    out.set(data.subarray(start, start + len), p);
    p += len;
  }
  const sum = adler32(data);
  out[p++] = (sum >>> 24) & 0xff;
  out[p++] = (sum >>> 16) & 0xff;
  out[p++] = (sum >>> 8) & 0xff;
  out[p++] = sum & 0xff;
  return out;
}

/** Inflate a zlib stream produced by `zlibStored` (used by the verification scripts). */
export async function zlibInflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new DecompressionStream('deflate');
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  const pump = (async () => {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
    }
  })();
  await writer.write(new Uint8Array(data));
  await writer.close();
  await pump;
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}
