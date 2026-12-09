// Round-trip the binary atlas index writer against a real shipped index.
//
//   npx tsx packages/cli/verify-index.ts "D:/Webapps/smack_studio_editor/Ari-character_ref"
//
// Reads texturesDataBinary.txt with the core reader, re-encodes the same records with the
// io writer (both node:zlib deflate and stored-block fallback), re-reads the written bytes,
// and requires the record set to match exactly.

import fs from 'node:fs';
import path from 'node:path';
import { parseTextureIndexBinary } from '@smack/core';
import { encodeTextureIndexBinary } from '../app/src/io/atlasIndex';
import { bytes, deflateBlock, fail, indexSummary } from './lib';

function checkChain(data: Uint8Array): string[] {
  const problems: string[] = [];
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let p = 0;
  let blocks = 0;
  while (p + 48 <= data.length) {
    if (view.getUint32(p, true) !== 0x9e2a83c1) {
      problems.push(`no magic at byte ${p}`);
      break;
    }
    const compressed = Number(view.getBigInt64(p + 32, true));
    const start = p + 48;
    if (compressed <= 0 || start + compressed > data.length) {
      problems.push(`block ${blocks} size ${compressed} does not fit`);
      break;
    }
    blocks++;
    p = start + compressed;
  }
  if (p !== data.length) problems.push(`chain ends at ${p} of ${data.length}`);
  if (blocks === 0) problems.push('no blocks');
  return problems;
}

async function main(): Promise<void> {
  const dir = process.argv[2];
  if (!dir) fail('usage: npx tsx packages/cli/verify-index.ts <character-folder>');
  const file = path.join(dir, 'texturesDataBinary.txt');
  if (!fs.existsSync(file)) fail(`${file} not found`);

  const source = new Uint8Array(fs.readFileSync(file));
  const original = await parseTextureIndexBinary(source);
  const expected = indexSummary(original.entries);
  console.log(`source        ${bytes(source.length)}`);
  console.log(`records       ${original.entries.length}`);
  console.log(`pages         ${original.numAtlases}`);
  console.log(`tags          ${original.atlasTags.join(', ')}`);
  console.log(`y origin      ${original.yFromBottom ? 'bottom' : 'top'}`);
  console.log(`chain         ${checkChain(source).join('; ') || 'valid'}`);

  let failed = false;
  for (const [label, compress] of [
    ['deflate', deflateBlock],
    ['stored', undefined],
  ] as const) {
    const written = encodeTextureIndexBinary(
      original.entries,
      original.numAtlases,
      original.atlasTags,
      { compress },
    );
    const reparsed = await parseTextureIndexBinary(written);
    const actual = indexSummary(reparsed.entries);
    const missing = expected.filter((key) => !actual.includes(key));
    const extra = actual.filter((key) => !expected.includes(key));
    const chain = checkChain(written);
    const ok = missing.length === 0 && extra.length === 0 && chain.length === 0;
    if (!ok) failed = true;
    console.log(`\nwriter        ${label}`);
    console.log(`  bytes       ${bytes(written.length)} (${((written.length / source.length) * 100).toFixed(1)}% of source)`);
    console.log(`  records     ${reparsed.entries.length}`);
    console.log(`  pages       ${reparsed.numAtlases}`);
    console.log(`  chain       ${chain.join('; ') || 'valid'}`);
    console.log(`  equal       ${ok ? 'yes' : 'NO'}`);
    if (missing.length > 0) {
      console.log(`  missing     ${missing.length}: ${missing.slice(0, 3).map((k) => entryKeyName(k)).join(', ')}`);
    }
    if (extra.length > 0) {
      console.log(`  extra       ${extra.length}: ${extra.slice(0, 3).map((k) => entryKeyName(k)).join(', ')}`);
    }
  }

  if (failed) fail('\nverify-index: the writer did not reproduce the source records');
  console.log('\nverify-index: OK');
}

function entryKeyName(key: string): string {
  return key.split('|')[0] ?? key;
}

void main();
