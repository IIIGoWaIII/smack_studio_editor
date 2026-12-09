// Dump printable ASCII and UTF-16LE strings from a binary to a text file, one per line.
// Usage: node tools/extract-strings.mjs <binary> <out.txt> [minLen]
import { readFileSync, writeFileSync } from 'node:fs';

const [bin, out, minLenArg] = process.argv.slice(2);
if (!bin || !out) {
  console.error('usage: node tools/extract-strings.mjs <binary> <out.txt> [minLen]');
  process.exit(1);
}
const minLen = Number(minLenArg ?? 6);
const buf = readFileSync(bin);

const lines = [];

// ASCII runs
{
  let start = -1;
  const isPrintable = (b) => b >= 0x20 && b <= 0x7e || b === 0x09;
  for (let i = 0; i <= buf.length; i++) {
    const ok = i < buf.length && isPrintable(buf[i]);
    if (ok) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      if (i - start >= minLen) lines.push(buf.toString('latin1', start, i));
      start = -1;
    }
  }
}

// UTF-16LE runs (UE FString wide chars)
{
  let start = -1;
  const isWidePrintable = (lo, hi) => hi === 0 && lo >= 0x20 && lo <= 0x7e;
  for (let i = 0; i + 1 <= buf.length; i += 1) {
    // Aligned on even offsets only; UE writes wide strings at arbitrary alignment in
    // reflection data, so scan every offset but require both bytes to look right.
  }
  for (let i = 0; i + 1 < buf.length; i += 1) {
    const ok = isWidePrintable(buf[i], buf[i + 1]);
    if (ok) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      const units = Math.floor((i - start) / 2);
      if (units >= minLen) lines.push(buf.toString('utf16le', start, start + units * 2));
      start = -1;
    }
  }
}

const unique = [...new Set(lines)];
unique.sort();
writeFileSync(out, unique.join('\n'));
console.log(`wrote ${unique.length} strings to ${out}`);
