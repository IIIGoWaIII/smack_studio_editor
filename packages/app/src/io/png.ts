// Minimal PNG writer (8-bit RGBA, no interlace) built on the stored zlib encoder.
//
// The browser export path encodes pages with `HTMLCanvasElement.toBlob`, which gives
// real compression; this encoder is the dependency-free fallback so the Node CLI and
// any non-canvas caller can still produce loadable PNGs. Filter type 0 on every row
// keeps it simple and deterministic.

import type { AtlasSource } from './pixels';
import { crc32, zlibStored } from './zlib';

const SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function u32be(value: number): Uint8Array {
  return new Uint8Array([
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ]);
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new Uint8Array([type.charCodeAt(0), type.charCodeAt(1), type.charCodeAt(2), type.charCodeAt(3)]);
  const body = new Uint8Array(typeBytes.length + data.length);
  body.set(typeBytes, 0);
  body.set(data, typeBytes.length);
  const out = new Uint8Array(4 + body.length + 4);
  out.set(u32be(data.length), 0);
  out.set(body, 4);
  out.set(u32be(crc32(body)), 4 + body.length);
  return out;
}

function concat(parts: Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** Encode RGBA pixels as a PNG file. */
export function encodePng(source: AtlasSource): Uint8Array {
  const rowBytes = source.width * 4 + 1;
  const raw = new Uint8Array(rowBytes * source.height);
  for (let y = 0; y < source.height; y++) {
    const dst = y * rowBytes;
    raw[dst] = 0;
    raw.set(source.data.subarray(y * source.width * 4, (y + 1) * source.width * 4), dst + 1);
  }

  const ihdr = new Uint8Array(13);
  ihdr.set(u32be(source.width), 0);
  ihdr.set(u32be(source.height), 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type: RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const idat = zlibStored(raw);
  const parts = [SIGNATURE, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', new Uint8Array(0))];
  return concat(parts, parts.reduce((sum, p) => sum + p.length, 0));
}
