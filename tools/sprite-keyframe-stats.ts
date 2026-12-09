// Sprite keyframe field distributions and sheet references in a character document.
// Usage: npx tsx tools/sprite-keyframe-stats.ts <character.txt>
import { readFileSync } from 'node:fs';

const doc = JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as any;
const fields = [
  'uniqueId',
  'timelineId',
  'packedWidth',
  'packedHeight',
  'packedTopLeftXOffset',
  'packedTopLeftYOffset',
  'atlasX',
  'atlasY',
  'cellIndex',
  'effectGlowMultiplier',
  'effectOpacity',
  'effectScale',
  'effectOffsetX',
  'effectOffsetY',
  'effectOffsetZ',
];
const acc = new Map<string, { vals: Set<string>; nonEmpty: number }>();
let frames = 0;
let contents = 0;
for (const a of doc.animations ?? [])
  for (const v of a.spriteKeyframesDict_values ?? []) {
    frames++;
    for (const c of v.contentList ?? []) {
      contents++;
      for (const f of fields) {
        const val = c[f];
        const rec = acc.get(f) ?? { vals: new Set<string>(), nonEmpty: 0 };
        rec.vals.add(String(val));
        if (val !== '' && val !== 0) rec.nonEmpty++;
        acc.set(f, rec);
      }
      const oc = (acc.get('overrideCanvasScale') ?? { vals: new Set<string>(), nonEmpty: 0 });
      oc.vals.add(String(v.overrideCanvasScale));
      acc.set('overrideCanvasScale', oc);
      const td = acc.get('tweenDisabled') ?? { vals: new Set<string>(), nonEmpty: 0 };
      td.vals.add(String(v.tweenDisabled));
      acc.set('tweenDisabled', td);
    }
  }
console.log(`sprite keyframe frames=${frames} contentList entries=${contents}`);
for (const [f, r] of acc) console.log(`${f}: distinct=${r.vals.size} nonzero=${r.nonEmpty} sample=${[...r.vals].slice(0, 8).join('|')}`);

// sheet references
const sheetNames = new Set<string>();
let sheetObjects = 0;
function scan(node: any) {
  if (Array.isArray(node)) return node.forEach(scan);
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node.staticSpriteSheets) && node.staticSpriteSheets.length) {
    for (const s of node.staticSpriteSheets) {
      sheetObjects++;
      sheetNames.add(JSON.stringify(s).slice(0, 160));
    }
  }
  for (const v of Object.values(node)) scan(v);
}
scan(doc);
console.log(`staticSpriteSheets arrays non-empty: ${sheetObjects}`);
for (const s of [...sheetNames].slice(0, 6)) console.log(`  ${s}`);

// timelines: sprite timelines and their sheet fields
const tl = new Map<string, number>();
for (const a of doc.animations ?? [])
  for (const t of a.animationTimelines ?? []) {
    const k = Object.keys(t).filter((x) => /sheet|Sheet|sprite|Sprite/i.test(x)).join('+') || '(none)';
    tl.set(k, (tl.get(k) ?? 0) + 1);
  }
console.log('timeline sheet-ish fields:', JSON.stringify([...tl.entries()].slice(0, 10)));
const t0 = (doc.animations ?? [])[0]?.animationTimelines?.[0];
console.log('timeline[0] keys:', Object.keys(t0 ?? {}).join(', '));
console.log('timeline[0]:', JSON.stringify(t0).slice(0, 600));
