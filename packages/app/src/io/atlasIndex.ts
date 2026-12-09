// The atlas index writer. `packages/core/src/textureIndex.ts` reads both shipped forms;
// this module writes them, byte-compatibly with the reader.
//
// Binary layout, measured on `Ari-character_ref/texturesDataBinary.txt` (26,394 B):
//
//   48-byte block header, repeated per zlib block:
//     +0  u32  magic 0x9E2A83C1 (C1 83 2A 9E), +4 u32 0
//     +8  u64  131072                        (block size)
//     +16 u64  compressed size               (documented offset)
//     +24 u64  uncompressed size
//     +32 u64  compressed size               (the reader reads this one)
//     +40 u64  uncompressed size
//   then `compressed` bytes of zlib stream inflating to at most 131,072 bytes.
//
// The concatenated payload is `[totalBytes:i32][recordCount:i32]` followed by records
// `FString name; i32 atlasIndex, x, y, w, h; FString tag` where an FString is
// `i32 lengthIncludingNul` + ANSI bytes + NUL. `totalBytes = payloadLength - 4`.
//
// `y` is **bottom-origin**: y = pageHeight - topY - h. The JSON form is top-origin.

import type { TextureEntry } from '@smack/core';
import { zlibStored } from './zlib';

/** What the reader treats as one zlib block (128 KiB). */
const BLOCK_PAYLOAD = 128 * 1024;
const BLOCK_HEADER = 48;
const MAGIC = 0x9e2a83c1;

/** Per-block compression hook; defaults to stored deflate blocks. */
export type BlockCompressor = (block: Uint8Array) => Uint8Array;

export interface BinaryIndexOptions {
  /**
   * Compress one <=128 KiB payload block. Defaults to a stored-block zlib stream,
   * which is valid but not smaller. Node callers can pass `deflateSync` from
   * `node:zlib` (its output starts `0x78 0x9c`, like the shipped files).
   */
  compress?: BlockCompressor;
}

function latin1(text: string, what: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code > 0xff) {
      throw new Error(`${what} "${text}" is not ANSI (U+${code.toString(16)}); the shipped index is latin-1`);
    }
    out[i] = code;
  }
  return out;
}

function storedZlib(block: Uint8Array): Uint8Array {
  return zlibStored(block);
}

/** Encode entries as the binary index the core reader parses. */
export function encodeTextureIndexBinary(
  entries: readonly TextureEntry[],
  numAtlases: number,
  atlasTags: readonly string[],
  options: BinaryIndexOptions = {},
): Uint8Array {
  const derivedAtlases = entries.reduce((max, e) => Math.max(max, e.atlasIndex + 1), 0);
  if (numAtlases > 0 && numAtlases < derivedAtlases) {
    throw new Error(
      `texture index writes ${derivedAtlases} atlas pages but numAtlases is ${numAtlases}; ` +
        'the binary form derives the count from max(atlasIndex)+1 so a page would be unreachable',
    );
  }
  if (entries.length > 0 && atlasTags.length === 0) {
    throw new Error('texture index needs at least one atlas tag (Editor / Battle)');
  }

  const names = entries.map((e) => latin1(e.name, 'texture name'));
  const tags = entries.map((e) => latin1(e.tag, `tag of ${e.name}`));
  let size = 8;
  for (let i = 0; i < entries.length; i++) {
    size += 4 + names[i]!.length + 1; // name FString + NUL
    size += 20; // atlasIndex, x, y, w, h
    size += 4 + tags[i]!.length + 1; // tag FString + NUL
  }

  const payload = new Uint8Array(size);
  const view = new DataView(payload.buffer);
  view.setInt32(0, payload.length - 4, true);
  view.setInt32(4, entries.length, true);
  let p = 8;
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!;
    if (!entry.name) throw new Error(`texture index record ${i} has no name`);
    if (entry.w <= 0 || entry.h <= 0) {
      throw new Error(`texture index record ${i} (${entry.name}) is ${entry.w}x${entry.h}; the reader rejects it`);
    }
    const name = names[i]!;
    view.setInt32(p, name.length + 1, true);
    p += 4;
    payload.set(name, p);
    p += name.length;
    payload[p++] = 0;
    view.setInt32(p, entry.atlasIndex, true);
    view.setInt32(p + 4, entry.x, true);
    view.setInt32(p + 8, entry.y, true);
    view.setInt32(p + 12, entry.w, true);
    view.setInt32(p + 16, entry.h, true);
    p += 20;
    const tag = tags[i]!;
    view.setInt32(p, tag.length + 1, true);
    p += 4;
    payload.set(tag, p);
    p += tag.length;
    payload[p++] = 0;
  }
  if (p !== payload.length) {
    throw new Error(`texture index payload size mismatch: wrote ${p} of ${payload.length} bytes`);
  }

  const compress = options.compress ?? storedZlib;
  const blocks: Uint8Array[] = [];
  for (let start = 0; start < payload.length || start === 0; start += BLOCK_PAYLOAD) {
    const block = payload.subarray(start, Math.min(payload.length, start + BLOCK_PAYLOAD));
    const compressed = compress(block);
    const header = new Uint8Array(BLOCK_HEADER);
    const headerView = new DataView(header.buffer);
    headerView.setUint32(0, MAGIC, true);
    headerView.setUint32(4, 0, true);
    headerView.setBigUint64(8, BigInt(BLOCK_PAYLOAD), true);
    headerView.setBigUint64(16, BigInt(compressed.length), true);
    headerView.setBigUint64(24, BigInt(block.length), true);
    headerView.setBigUint64(32, BigInt(compressed.length), true);
    headerView.setBigUint64(40, BigInt(block.length), true);
    blocks.push(header, compressed);
    if (payload.length === 0) break;
  }

  const total = blocks.reduce((sum, b) => sum + b.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const block of blocks) {
    out.set(block, at);
    at += block.length;
  }
  return out;
}

interface JsonEntry {
  name: string;
  texture: string;
  atlasIndex: number;
  textureX: number;
  textureY: number;
  textureWidth: number;
  textureHeight: number;
  tag: string;
}

/**
 * Encode entries as `texturesData.txt`. Entries must be **top-origin**; the binary
 * writer is the one that flips to bottom-origin. `texture` is written as an empty
 * string: the shipped value is a transient `/Engine/Transient.Texture2D_N` path that
 * has no on-disk meaning and must not be invented.
 */
export function encodeTextureIndexJson(
  entries: readonly TextureEntry[],
  numAtlases: number,
  atlasTags: readonly string[],
): string {
  const textureEntryList: JsonEntry[] = entries.map((e) => ({
    name: e.name,
    texture: '',
    atlasIndex: e.atlasIndex,
    textureX: e.x,
    textureY: e.y,
    textureWidth: e.w,
    textureHeight: e.h,
    tag: e.tag,
  }));
  const doc = { textureEntryList, numAtlases, atlasTags: [...atlasTags] };
  return JSON.stringify(doc, null, '\t').replace(/\n/g, '\r\n');
}

/** Flip top-origin entries to the binary form's bottom-origin `y` using page heights. */
export function toBottomOrigin(entries: readonly TextureEntry[], pageHeights: readonly number[]): TextureEntry[] {
  return entries.map((entry) => {
    const height = pageHeights[entry.atlasIndex];
    if (height === undefined) {
      throw new Error(`texture "${entry.name}" is on atlas ${entry.atlasIndex}, which has no page height`);
    }
    return { ...entry, y: height - entry.y - entry.h };
  });
}
