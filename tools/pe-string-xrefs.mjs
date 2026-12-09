// Locate code that references a string in a PE image by scanning for RIP-relative LEA
// instructions. This is how a symbol-less UE4 shipping binary can still be navigated:
// user-facing strings are referenced directly by the code that prints them.
import { readFileSync } from 'node:fs';

const [file, ...needles] = process.argv.slice(2);
const buf = readFileSync(file);

// --- minimal PE parse ---
const peOff = buf.readUInt32LE(0x3c);
const imageBase = Number(buf.readBigUInt64LE(peOff + 0x18 + 24));
const numSections = buf.readUInt16LE(peOff + 6);
const optSize = buf.readUInt16LE(peOff + 20);
const sectionTable = peOff + 24 + optSize;
const sections = [];
for (let i = 0; i < numSections; i++) {
  const s = sectionTable + i * 40;
  const name = buf.toString('latin1', s, s + 8).replace(/\0+$/, '');
  sections.push({
    name,
    realSize: buf.readUInt32LE(s + 8),
    va: buf.readUInt32LE(s + 12),
    rawSize: buf.readUInt32LE(s + 16),
    rawPtr: buf.readUInt32LE(s + 20),
  });
}
console.log(`imageBase=0x${imageBase.toString(16)} sections=${sections.map((s) => s.name).join(',')}`);
const text = sections.find((s) => s.name === '.text');
if (!text) throw new Error('no .text');
const rvaToOff = (rva) => {
  for (const s of sections) if (rva >= s.va && rva < s.va + Math.max(s.realSize, s.rawSize)) return s.rawPtr + (rva - s.va);
  return -1;
};

for (const needle of needles) {
  const bytes = Buffer.from(needle, 'latin1');
  const at = buf.indexOf(bytes);
  if (at < 0) {
    console.log(`\n"${needle}": not found`);
    continue;
  }
  // file offset -> RVA -> VA
  let rva = -1;
  for (const s of sections) if (at >= s.rawPtr && at < s.rawPtr + s.rawSize) rva = s.va + (at - s.rawPtr);
  const va = imageBase + rva;
  console.log(`\n"${needle}" file=0x${at.toString(16)} rva=0x${rva.toString(16)} va=0x${va.toString(16)}`);

  // scan .text for RIP-relative LEA/MOV that targets this VA
  const start = text.rawPtr;
  const end = text.rawPtr + text.rawSize;
  const hits = [];
  for (let i = start; i + 7 <= end; i++) {
    const b0 = buf[i], b1 = buf[i + 1], b2 = buf[i + 2];
    // 48/4C 8D /r  (LEA r64, [rip+disp32]) and 48/4C 8B /r (MOV r64, [rip+disp32])
    if ((b0 === 0x48 || b0 === 0x4c) && (b1 === 0x8d || b1 === 0x8b)) {
      const modrm = b2;
      if ((modrm & 0xc7) !== 0x05) continue; // mod=00, rm=101 -> RIP-relative
      const disp = buf.readInt32LE(i + 3);
      const target = imageBase + text.va + (i - text.rawPtr) + 7 + disp;
      if (target === va) hits.push(i);
    }
  }
  console.log(`  ${hits.length} rip-relative reference(s):`);
  for (const h of hits.slice(0, 12)) console.log(`    file=0x${h.toString(16)} va=0x${(imageBase + text.va + (h - text.rawPtr)).toString(16)}`);
}
