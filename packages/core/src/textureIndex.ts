// The atlas index. The shipped game writes it two ways:
//   texturesData.txt        plain JSON, { textureEntryList, numAtlases, atlasTags }
//   texturesDataBinary.txt  UE FArchive dump, zlib blocks holding the same records
// The binary form stores name, atlasIndex, x, y, w, h, tag back to back with no
// field padding, so we read it as raw unaligned little endian.

export interface TextureEntry {
  name: string;
  atlasIndex: number;
  x: number;
  y: number;
  w: number;
  h: number;
  tag: string;
}

export interface TextureIndex {
  numAtlases: number;
  atlasTags: string[];
  entries: TextureEntry[];
  byName: ReadonlyMap<string, TextureEntry>;
  /** Newer files measure y from the bottom of the atlas. */
  yFromBottom: boolean;
}

interface RawJsonEntry {
  name: string;
  atlasIndex: number;
  textureX: number;
  textureY: number;
  textureWidth: number;
  textureHeight: number;
  tag: string;
}

export function buildIndex(
  entries: TextureEntry[],
  numAtlases: number,
  atlasTags: string[],
  yFromBottom = false,
): TextureIndex {
  const byName = new Map<string, TextureEntry>();
  for (const e of entries) byName.set(e.name, e);
  return { entries, numAtlases, atlasTags, byName, yFromBottom };
}

/** Rewrites every rect so y is measured from the top, which is what renderers expect. */
export function toTopLeftOrigin(index: TextureIndex, atlasHeights: number[]): TextureIndex {
  if (!index.yFromBottom) return index;
  const entries = index.entries.map((e) => {
    const height = atlasHeights[e.atlasIndex];
    if (height === undefined) return e;
    return { ...e, y: height - e.y - e.h };
  });
  return buildIndex(entries, index.numAtlases, index.atlasTags, false);
}

export function parseTextureIndexJson(text: string): TextureIndex {
  const raw = JSON.parse(text) as {
    textureEntryList: RawJsonEntry[];
    numAtlases: number;
    atlasTags: string[];
  };
  const entries = raw.textureEntryList.map((e) => ({
    name: e.name,
    atlasIndex: e.atlasIndex,
    x: e.textureX,
    y: e.textureY,
    w: e.textureWidth,
    h: e.textureHeight,
    tag: e.tag,
  }));
  return buildIndex(entries, raw.numAtlases, raw.atlasTags ?? []);
}

export function isBinaryTextureIndex(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0xc1 &&
    bytes[1] === 0x83 &&
    bytes[2] === 0x2a &&
    bytes[3] === 0x9e
  );
}

export async function parseTextureIndexBinary(bytes: Uint8Array): Promise<TextureIndex> {
  if (!isBinaryTextureIndex(bytes)) throw new Error('not a texturesDataBinary file');

  const blocks = await readZlibBlocks(bytes);
  if (!blocks.length) throw new Error('no zlib blocks found in texture index');

  const payload = concat(blocks);
  if (payload.length < 8) {
    throw new Error(
      `texture index payload too short (${payload.length} bytes): the block decompressor returned nothing`,
    );
  }
  const declaredCount = readInt32(payload, 4);
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);

  const entries: TextureEntry[] = [];
  let p = 8;
  for (let i = 0; i < declaredCount; i++) {
    if (p + 4 > payload.length) {
      throw new Error(
        `texture index truncated at record ${i} of ${declaredCount} (${payload.length} bytes decoded)`,
      );
    }
    const name = readFString(view, payload, p);
    p = name.next;
    if (p + 20 > payload.length) {
      throw new Error(`texture index truncated inside record ${i} (${name.value})`);
    }
    const atlasIndex = view.getInt32(p, true);
    const x = view.getInt32(p + 4, true);
    const y = view.getInt32(p + 8, true);
    const w = view.getInt32(p + 12, true);
    const h = view.getInt32(p + 16, true);
    p += 20;
    const tag = readFString(view, payload, p);
    p = tag.next;
    if (!name.value || w <= 0 || h <= 0) {
      throw new Error(`texture index record ${i} is malformed (${name.value} ${w}x${h})`);
    }
    entries.push({ name: name.value, atlasIndex, x, y, w, h, tag: tag.value });
  }

  const numAtlases = Math.max(1, ...entries.map((e) => e.atlasIndex + 1));
  const atlasTags = [...new Set(entries.map((e) => e.tag))];
  return buildIndex(entries, numAtlases, atlasTags, true);
}

// Every block is preceded by the same 48 byte header the file starts with:
//   magic, zero, prevUncompressed, prevCompressed, uncompressed, compressed
// so the compressed size is exact and no trailing-byte probing is needed.
const BLOCK_HEADER = 48;

async function readZlibBlocks(bytes: Uint8Array): Promise<Uint8Array[]> {
  const out: Uint8Array[] = [];
  let p = 0;
  while (p + BLOCK_HEADER <= bytes.length) {
    if (!isBinaryTextureIndex(bytes.subarray(p, p + 4))) break;
    const view = new DataView(bytes.buffer, bytes.byteOffset + p, bytes.byteLength - p);
    const compressed = Number(view.getBigInt64(32, true));
    const start = p + BLOCK_HEADER;
    if (compressed <= 0 || start + compressed > bytes.length) break;
    const block = await tryInflateExact(bytes.subarray(start, start + compressed));
    if (!block) break;
    out.push(block);
    p = start + compressed;
  }
  if (out.length) return out;
  return scanZlibBlocks(bytes);
}

// Fallback for files whose header chain is broken: try every zlib header and shrink
// the slice until it ends exactly at the end of the stream.
const MAX_PADDING = 4096;

async function scanZlibBlocks(bytes: Uint8Array): Promise<Uint8Array[]> {
  const starts: number[] = [];
  for (let i = 4; i < bytes.length - 1; i++) {
    if (bytes[i] === 0x78 && bytes[i + 1] === 0x9c) starts.push(i);
  }
  const out: Uint8Array[] = [];
  for (let s = 0; s < starts.length; s++) {
    const start = starts[s]!;
    const nextStart = s + 1 < starts.length ? starts[s + 1]! : bytes.length;
    for (let pad = 0; pad <= MAX_PADDING; pad++) {
      const end = nextStart - pad;
      if (end - start < 8) break;
      const found = await tryInflateExact(bytes.subarray(start, end));
      if (found) {
        out.push(found);
        break;
      }
    }
  }
  return out;
}

async function tryInflateExact(data: Uint8Array): Promise<Uint8Array | null> {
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

  try {
    await writer.write(new Uint8Array(data));
    await writer.close();
  } catch {
    // surfaced by the reader
  }
  try {
    await pump;
  } catch {
    return null;
  }
  return concat(chunks, size);
}

function readInt32(bytes: Uint8Array, at: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getInt32(at, true);
}

function readFString(
  view: DataView,
  bytes: Uint8Array,
  at: number,
): { value: string; next: number } {
  const len = view.getInt32(at, true);
  const start = at + 4;
  if (len === 0) return { value: '', next: start };
  if (len < 0) {
    const units = -len;
    const slice = bytes.subarray(start, start + units * 2);
    return { value: new TextDecoder('utf-16le').decode(slice).replace(/\0+$/, ''), next: start + units * 2 };
  }
  const slice = bytes.subarray(start, start + len);
  return {
    value: new TextDecoder('latin1').decode(slice).replace(/\0+$/, ''),
    next: start + len,
  };
}

function concat(parts: Uint8Array[], size?: number): Uint8Array {
  const total = size ?? parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export function textureName(
  layerId: string,
  configIndex: number,
  kind: 'albedo' | 'scaledUp' | 'depth' | 'boneWeight',
  side: 0 | 1,
): string {
  // Older characters name layers Layer<n>, newer ones use a generated uniqueId; the
  // texture name is always the layer's own id.
  const suffix = kind === 'albedo' ? '' : `_${kind}`;
  return `${layerId}_${configIndex}${suffix}_${side}`;
}
