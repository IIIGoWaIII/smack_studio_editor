// Timeline types, sprite timelines, and how keyframes map to atlas entries.
// Usage: npx tsx tools/timeline-types.ts <character.txt>
import { readFileSync } from 'node:fs';

const doc = JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as any;
const types = new Map<string, number>();
const spriteSheetsOnTimeline = new Map<string, number>();
for (const a of doc.animations ?? [])
  for (const t of a.animationTimelines ?? []) {
    types.set(t.timelineType, (types.get(t.timelineType) ?? 0) + 1);
    for (const k of Object.keys(t)) if (/sheet/i.test(k)) spriteSheetsOnTimeline.set(k, (spriteSheetsOnTimeline.get(k) ?? 0) + 1);
  }
console.log('timelineType counts:', JSON.stringify([...types.entries()].sort((a, b) => b[1] - a[1])));
console.log('sheet fields on timelines:', JSON.stringify([...spriteSheetsOnTimeline.entries()]));

// how many sprite keyframe contents per timeline
const perTimeline = new Map<number, number>();
for (const a of doc.animations ?? [])
  for (const v of a.spriteKeyframesDict_values ?? [])
    for (const c of v.contentList ?? []) perTimeline.set(c.timelineId, (perTimeline.get(c.timelineId) ?? 0) + 1);
console.log('sprite keyframe contents per timelineId:', JSON.stringify([...perTimeline.entries()].sort((a, b) => a[0] - b[0])));

// does every content correspond to a staticSprite_Animation_<anim>_<frame>?
const anim = (doc.animations ?? [])[0];
console.log('animation[0] name:', anim.name, 'numFrames:', anim.numFrames, 'spriteKeys:', anim.spriteKeyframesDict_keys?.length);
console.log('sprite keys sample:', (anim.spriteKeyframesDict_keys ?? []).slice(0, 12).join(','));
console.log('sprite timelineIds sample:', (anim.spriteKeyframesDict_timelineIds ?? []).slice(0, 12).join(','));
