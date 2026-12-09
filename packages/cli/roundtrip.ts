// Round-trip a character folder: read it with the core reader, re-export the document
// and the binary index, and report exactly where the bytes differ.
//
//   npx tsx packages/cli/roundtrip.ts "D:/.../Characters/Ari"
//   npx tsx packages/cli/roundtrip.ts "D:/.../Characters/Ari" --write out-character.txt
//
// Document text is expected to differ (shipped floats carry 17-digit float32 noise and
// the core formatter rounds the last digit), so text diffs are reported but do not fail.
// A structural document change or an index record mismatch exits 1. If the core exporter
// is missing, prints a stub message and exits 2.

import fs from 'node:fs';
import path from 'node:path';
import { exportCharacter, parseCharacterText, parseTextureIndexBinary } from '@smack/core';
import { encodeTextureIndexBinary } from '../app/src/io/atlasIndex';
import { bytes, deflateBlock, fail, indexSummary, loadFolder } from './lib';

function firstDifference(a: string, b: string): { at: number; a: string; b: string; line: number } | null {
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i++) {
    if (a[i] !== b[i]) {
      const line = a.slice(0, i).split('\n').length;
      return {
        at: i,
        a: JSON.stringify(a.slice(i, i + 40)),
        b: JSON.stringify(b.slice(i, i + 40)),
        line,
      };
    }
  }
  return null;
}

function differingCharacters(a: string, b: string): number {
  const max = Math.max(a.length, b.length);
  let count = 0;
  for (let i = 0; i < max; i++) if (a[i] !== b[i]) count++;
  return count;
}

/** Walk the repeating `[48-byte header][zlib stream]` chain the reader expects. */
function checkBlockChain(data: Uint8Array): string[] {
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
      problems.push(`block ${blocks} compressed size ${compressed} does not fit`);
      break;
    }
    blocks++;
    p = start + compressed;
  }
  if (p !== data.length) problems.push(`block chain ends at ${p} of ${data.length}`);
  if (blocks === 0) problems.push('no blocks');
  return problems;
}

interface CompareReport {
  structural: string[];
  valueMismatch: string[];
  numericDrift: number;
  numericExamples: string[];
}

function isNear(a: number, b: number): boolean {
  if (a === b) return true;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  const scale = Math.max(Math.abs(a), Math.abs(b));
  return Math.abs(a - b) <= scale * Number.EPSILON * 8;
}

/**
 * Compare two parsed documents. Numbers within 8 ulp count as drift (the core float
 * formatter loses the last digit on some doubles); anything else is a real difference.
 */
function compareValues(a: unknown, b: unknown, at: string, out: CompareReport): void {
  if (typeof a === 'number' && typeof b === 'number') {
    if (a === b) return;
    if (isNear(a, b)) {
      out.numericDrift++;
      if (out.numericExamples.length < 3) out.numericExamples.push(`${at}: ${a} vs ${b}`);
    } else {
      out.valueMismatch.push(`${at}: ${a} vs ${b}`);
    }
    return;
  }
  if (typeof a !== typeof b) {
    out.structural.push(`${at}: type ${typeof a} vs ${typeof b}`);
    return;
  }
  if (a === null || b === null) {
    if (a !== b) out.valueMismatch.push(`${at}: ${String(a)} vs ${String(b)}`);
    return;
  }
  if (typeof a !== 'object') {
    if (!Object.is(a, b)) out.valueMismatch.push(`${at}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
    return;
  }
  const aIsArray = Array.isArray(a);
  if (aIsArray !== Array.isArray(b)) {
    out.structural.push(`${at}: array vs object`);
    return;
  }
  if (aIsArray && Array.isArray(b)) {
    if (a.length !== b.length) out.structural.push(`${at}: length ${a.length} vs ${b.length}`);
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      compareValues(a[i], b[i], `${at}[${i}]`, out);
    }
    return;
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const ak = Object.keys(ao);
  const bk = Object.keys(bo);
  if (ak.join('\u0000') !== bk.join('\u0000')) {
    out.structural.push(`${at}: keys ${ak.length} vs ${bk.length} (${ak.slice(0, 3)} vs ${bk.slice(0, 3)})`);
  }
  for (const key of ak) compareValues(ao[key], bo[key], `${at}.${key}`, out);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dir = args[0];
  if (!dir) fail('usage: npx tsx packages/cli/roundtrip.ts <character-folder> [--write out.txt]');
  const writeAt = args.indexOf('--write');
  const writeTo = writeAt >= 0 ? args[writeAt + 1] : undefined;

  const loaded = await loadFolder(dir);
  const sourceText = fs.readFileSync(path.join(dir, 'character.txt'), 'utf8');

  let exportedText: string;
  try {
    exportedText = exportCharacter(loaded.project);
  } catch (error) {
    console.error(
      `roundtrip: stub - the core CharacterProject exporter is unavailable (${String(error)})`,
    );
    process.exit(2);
  }

  if (writeTo) {
    fs.mkdirSync(path.dirname(path.resolve(writeTo)), { recursive: true });
    fs.writeFileSync(writeTo, exportedText);
    console.log(`wrote ${writeTo} (${bytes(Buffer.byteLength(exportedText))})`);
  }

  const reparsed = parseCharacterText(exportedText).value;
  const compare: CompareReport = { structural: [], valueMismatch: [], numericDrift: 0, numericExamples: [] };
  compareValues(loaded.project, reparsed, '$', compare);
  const valuesEqual = compare.structural.length === 0 && compare.valueMismatch.length === 0;
  const textEqual = exportedText === sourceText;
  const diff = firstDifference(sourceText, exportedText);
  console.log('document');
  console.log(`  source bytes     ${bytes(Buffer.byteLength(sourceText))}`);
  console.log(`  exported bytes   ${bytes(Buffer.byteLength(exportedText))}`);
  console.log(`  structure        ${compare.structural.length === 0 ? 'same' : 'CHANGED'}`);
  console.log(
    `  numeric drift    ${compare.numericDrift} value(s) within 8 ulp (core float formatter)` +
      (compare.numericExamples.length > 0 ? `, e.g. ${compare.numericExamples[0]}` : ''),
  );
  console.log(`  value mismatch   ${compare.valueMismatch.length}`);
  for (const item of [...compare.structural, ...compare.valueMismatch].slice(0, 5)) {
    console.log(`    ${item}`);
  }
  if (textEqual) {
    console.log('  text             byte-identical');
  } else if (diff) {
    console.log(`  text             differs at byte ${diff.at} (line ${diff.line})`);
    console.log(`    source   ${diff.a}`);
    console.log(`    exported ${diff.b}`);
    console.log(`    differing characters ${differingCharacters(sourceText, exportedText)}`);
    console.log('    (expected: shipped floats repeat digits such as 2.7999999523162842)');
  }

  const binPath = path.join(dir, 'texturesDataBinary.txt');
  let indexOk = true;
  if (fs.existsSync(binPath)) {
    const originalBytes = new Uint8Array(fs.readFileSync(binPath));
    const original = await parseTextureIndexBinary(originalBytes);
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
      const reparsedIndex = await parseTextureIndexBinary(written);
      const same =
        indexSummary(original.entries).join('\n') === indexSummary(reparsedIndex.entries).join('\n');
      const problems = checkBlockChain(written);
      if (!same || problems.length > 0) indexOk = false;
      console.log(`index (${label})`);
      console.log(`  source bytes   ${bytes(originalBytes.length)}`);
      console.log(`  written bytes  ${bytes(written.length)}`);
      console.log(`  records        ${original.entries.length} -> ${reparsedIndex.entries.length}`);
      console.log(`  pages          ${original.numAtlases} -> ${reparsedIndex.numAtlases}`);
      console.log(`  chain          ${problems.length === 0 ? 'valid' : problems.join('; ')}`);
      console.log(`  records equal  ${same ? 'yes' : 'NO'}`);
    }
  } else {
    console.log('index            no texturesDataBinary.txt (binary form is the one the game trusts)');
  }

  if (!valuesEqual) fail('roundtrip: parsed document changed across export');
  if (!indexOk) fail('roundtrip: binary index records changed across export');
  console.log('roundtrip        OK');
}

void main();
