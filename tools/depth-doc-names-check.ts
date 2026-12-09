// Verify every backticked identifier in the depth doc exists in the shipped string dump
// (or is a known JSON path / tool name / measured value). Guards against invented names.
import { readFileSync } from 'node:fs';

const doc = readFileSync('docs/features/02-depth-3d-pipeline.md', 'utf8');
const strings = new Set(readFileSync('C:/Users/rafal/AppData/Local/Temp/opencode/smack-strings.txt', 'utf8').split(/\r?\n/));
const tools = new Set(
  readFileSync('docs/features/02-depth-3d-pipeline.md', 'utf8').match(/tools\/[a-z0-9-]+\.ts/g) ?? [],
);
const tokens = new Set<string>();
for (const m of doc.matchAll(/`([^`]+)`/g)) {
  const t = m[1]!;
  if (/^tools\//.test(t) || /^[a-z]+$/i.test(t) || t.includes(' ') || t.includes('/') && !t.includes('Layer')) continue;
  tokens.add(t);
}
const missing: string[] = [];
for (const t of tokens) {
  const clean = t.replace(/[…{}].*$/, '').replace(/[.,:]$/, '');
  if (strings.has(t) || strings.has(clean)) continue;
  // allow prefixed families: DepthDrawingTool…Color -> DepthDrawingToolColor
  const expanded = t.replace('…', '');
  if (strings.has(expanded)) continue;
  missing.push(t);
}
console.log('tokens checked', tokens.size);
console.log('not found verbatim:', missing.join(' | '));
