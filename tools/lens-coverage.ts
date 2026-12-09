// Lens audit: walk every shipped character.txt, collect full leaf-key schema + value ranges.
// Usage: npx tsx tools/lens-coverage.ts
// Writes tools/lens-coverage-digest.json
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';

type Stat = {
  count: number;          // leaf occurrences across all docs
  docs: Set<string>;      // which characters have it
  paths: Set<string>;     // observed parent paths (up to 6)
  numMin: number; numMax: number;
  numNonInt: number;
  samples: Set<string>;   // non-number samples (bool/string) up to 12
  trueCount: number; falseCount: number;
};

const stats = new Map<string, Stat>();

function record(key: string, doc: string, path: string, v: unknown) {
  let s = stats.get(key);
  if (!s) { s = { count: 0, docs: new Set(), paths: new Set(), numMin: Infinity, numMax: -Infinity, numNonInt: 0, samples: new Set(), trueCount: 0, falseCount: 0 }; stats.set(key, s); }
  s.count++;
  s.docs.add(doc);
  if (s.paths.size < 8) s.paths.add(path);
  if (typeof v === 'number') {
    if (v < s.numMin) s.numMin = v;
    if (v > s.numMax) s.numMax = v;
    if (!Number.isInteger(v)) s.numNonInt++;
  } else if (typeof v === 'boolean') {
    if (v) s.trueCount++; else s.falseCount++;
    s.samples.add(String(v));
  } else if (typeof v === 'string') {
    s.samples.add(v.length > 48 ? v.slice(0, 45) + '…' : v);
  } else {
    s.samples.add('null' /*v === null ? 'null' : typeof v*/);
  }
}

function walk(node: unknown, doc: string, path: string, depth: number) {
  if (depth > 14) return;
  if (Array.isArray(node)) {
    // only walk first element of arrays of objects; record length
    let sk = stats.get(path + '#len');
    if (!sk) { sk = { count: 0, docs: new Set(), paths: new Set(), numMin: Infinity, numMax: -Infinity, numNonInt: 0, samples: new Set(), trueCount: 0, falseCount: 0 }; stats.set(path + '#len', sk); }
    sk.count++;
    sk.docs.add(doc);
    if (node.length < sk.numMin) sk.numMin = node.length;
    if (node.length > sk.numMax) sk.numMax = node.length;
    const sampleIdx = node.length > 0 ? [0, Math.floor(node.length / 2), node.length - 1] : [];
    for (const i of sampleIdx) walk(node[i], doc, `${path}[${i}]`, depth + 1);
    return;
  }
  if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      const p = path ? `${path}.${k}` : k;
      if (v !== null && typeof v === 'object') walk(v, doc, p, depth + 1);
      else record(k, doc, path, v);
    }
  }
}

const chars = readdirSync(ROOT).filter((d) => existsSync(join(ROOT, d, 'character.txt')));
for (const c of chars) {
  const doc = JSON.parse(readFileSync(join(ROOT, c, 'character.txt'), 'utf8'));
  walk(doc, c, '', 0);
}

// serialize
const out: Record<string, unknown> = {};
const keys = [...stats.keys()].sort();
for (const k of keys) {
  const s = stats.get(k)!;
  out[k] = {
    n: s.count,
    docs: s.docs.size,
    min: s.numMin === Infinity ? undefined : s.numMin,
    max: s.numMax === -Infinity ? undefined : s.numMax,
    nonInt: s.numNonInt,
    t: s.trueCount, f: s.falseCount,
    samples: [...s.samples].slice(0, 10),
    paths: [...s.paths].slice(0, 4),
  };
}
writeFileSync('tools/lens-coverage-digest.json', JSON.stringify({ characters: chars, schema: out }, null, 1));
console.log(`characters=${chars.length} leafKeys=${stats.size}`);
// print top-level schema
const top = keys.filter((k) => !k.includes('.') && !k.endsWith('#len'));
console.log('top-level:', top.join(', '));
